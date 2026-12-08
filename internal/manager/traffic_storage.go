package manager

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"time"
)

const trafficSummarySchema = `
CREATE TABLE IF NOT EXISTS traffic_usage (
	bucket TEXT NOT NULL,
	source_ip TEXT NOT NULL,
	inbound_user TEXT NOT NULL,
	upload INTEGER NOT NULL,
	download INTEGER NOT NULL,
	PRIMARY KEY(bucket,source_ip,inbound_user)
) WITHOUT ROWID;
`

func (s *stateStore) loadTrafficState(path string) (trafficState, error) {
	var state trafficState
	content, found, err := s.get(stateTrafficCheckpoint)
	if err != nil {
		return state, err
	}
	if found {
		err := json.Unmarshal(content, &state)
		return state, err
	}
	content, found, err = s.get(stateTraffic)
	if err != nil {
		return state, err
	}
	if !found {
		content, err = os.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			return state, nil
		}
		if err != nil {
			return state, err
		}
	}

	var legacy struct {
		trafficState
		Days map[string]trafficDay `json:"days"`
	}
	if err := json.Unmarshal(content, &legacy); err != nil {
		return state, err
	}
	if legacy.StartedAt.IsZero() {
		return state, errors.New("历史文件缺少采集起始时间")
	}
	payload, err := json.Marshal(legacy.trafficState)
	if err != nil {
		return state, err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return state, err
	}
	defer tx.Rollback()
	marker, err := tx.Exec("INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING", stateTrafficCheckpoint, payload)
	if err != nil {
		return state, err
	}
	inserted, err := marker.RowsAffected()
	if err != nil {
		return state, err
	}
	if inserted == 0 {
		if err := tx.QueryRow("SELECT value FROM app_state WHERE key=?", stateTrafficCheckpoint).Scan(&payload); err != nil {
			return state, err
		}
		err := json.Unmarshal(payload, &state)
		return state, err
	}
	if err := writeTrafficBuckets(tx, legacy.Days, "", ""); err != nil {
		return state, err
	}
	if _, err := tx.Exec("DELETE FROM app_state WHERE key=?", stateTraffic); err != nil {
		return state, err
	}
	return legacy.trafficState, tx.Commit()
}

func writeTrafficBuckets(tx *sql.Tx, buckets map[string]trafficDay, before, through string) error {
	if len(buckets) == 0 {
		return nil
	}
	stmt, err := tx.Prepare(`
		INSERT INTO traffic_usage(bucket,source_ip,inbound_user,upload,download) VALUES(?,?,?,?,?)
		ON CONFLICT(bucket,source_ip,inbound_user) DO UPDATE SET
			upload=traffic_usage.upload+excluded.upload, download=traffic_usage.download+excluded.download`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for key, bucket := range buckets {
		if len(key) == len(time.DateOnly) {
			key += "T00:00"
		}
		if key < before || key <= through {
			continue
		}
		for ip, users := range bucket {
			for user, usage := range users {
				if _, err := stmt.Exec(key, ip, user, usage.Upload, usage.Download); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func writeTrafficCheckpoint(tx *sql.Tx, snapshot trafficState) error {
	payload, err := json.Marshal(snapshot)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`
		INSERT INTO app_state(key,value) VALUES(?,?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`, stateTrafficCheckpoint, payload)
	return err
}

func (s *Service) saveTraffic() {
	if s.traffic == nil {
		return
	}
	if err := s.traffic.save(time.Now()); err != nil {
		s.appendLogf("保存流量历史失败：%v", err)
	}
}

func (c *trafficCollector) save(at time.Time) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	first := c.policy.currentMonth(at.In(c.location)).AddDate(0, 1-c.policy.retentionMonths, 0)
	cutoff := c.policy.start.at(first).Format(trafficKeyLayout)
	err := c.saveSummary(cutoff)
	c.storageError = err != nil
	if err != nil {
		return err
	}
	return c.saveDetails(at)
}

func (c *trafficCollector) saveSummary(cutoff string) error {
	if err := c.applySummaryBudget(cutoff); err != nil {
		return err
	}
	if !c.dirty && c.prunedBefore == cutoff {
		return nil
	}
	snapshot := c.state
	if !c.lastSampleAt.IsZero() {
		checkpoint := c.lastSampleAt.UTC()
		snapshot.SampledAt = &checkpoint
	}
	baselines, err := json.Marshal(snapshot.Active)
	if err != nil {
		return err
	}
	if len(baselines) > c.policy.maxBytes/4 {
		// 高并发时保存时间检查点，重启后重新建立缺失的基线。
		snapshot.Active = nil
	}
	for {
		next, err := c.writeSummary(snapshot, cutoff)
		if err == nil {
			c.state.PrunedThrough, c.state.SampledAt = next.PrunedThrough, next.SampledAt
			clear(c.pending)
			c.dirty = false
			c.prunedBefore = cutoff
			return nil
		}
		if !sqliteFull(err) {
			return err
		}
		removed, trimErr := evictOldestTraffic(c.store.db)
		if trimErr != nil {
			return errors.Join(err, trimErr)
		}
		if removed {
			continue
		}
		oldest, trimErr := c.oldestSummary(cutoff, snapshot.PrunedThrough, true)
		if trimErr != nil || oldest == "" {
			return errors.Join(err, trimErr)
		}
		snapshot.PrunedThrough = oldest
	}
}

func (c *trafficCollector) writeSummary(snapshot trafficState, cutoff string) (trafficState, error) {
	tx, err := c.store.db.Begin()
	if err != nil {
		return snapshot, err
	}
	defer tx.Rollback()
	var expired string
	if err := tx.QueryRow("SELECT coalesce(max(bucket),'') FROM traffic_usage WHERE bucket<?", cutoff).Scan(&expired); err != nil {
		return snapshot, err
	}
	snapshot.PrunedThrough = max(snapshot.PrunedThrough, expired)
	for key := range c.pending {
		if key < cutoff {
			snapshot.PrunedThrough = max(snapshot.PrunedThrough, key)
		}
	}
	if _, err := tx.Exec("DELETE FROM traffic_usage WHERE bucket<=?", snapshot.PrunedThrough); err != nil {
		return snapshot, err
	}
	if err := writeTrafficBuckets(tx, c.pending, cutoff, snapshot.PrunedThrough); err != nil {
		return snapshot, err
	}
	if !snapshot.StartedAt.IsZero() {
		if err := writeTrafficCheckpoint(tx, snapshot); err != nil {
			return snapshot, err
		}
	}
	return snapshot, tx.Commit()
}

func (c *trafficCollector) oldestSummary(cutoff, through string, includePending bool) (string, error) {
	var oldest string
	err := c.store.db.QueryRow(`
		SELECT coalesce(min(bucket),'') FROM traffic_usage WHERE bucket>=? AND bucket>?`, cutoff, through).Scan(&oldest)
	if includePending {
		for key := range c.pending {
			if key >= cutoff && key > through && (oldest == "" || key < oldest) {
				oldest = key
			}
		}
	}
	return oldest, err
}

func (c *trafficCollector) applySummaryBudget(cutoff string) error {
	if c.dbLimit == c.policy.maxBytes {
		return nil
	}
	var pageSize, pages int
	db := c.store.db
	if err := db.QueryRow("PRAGMA page_size").Scan(&pageSize); err != nil {
		return err
	}
	maxPages := c.policy.maxBytes / pageSize
	for {
		if err := db.QueryRow("PRAGMA page_count").Scan(&pages); err != nil {
			return err
		}
		if pages <= maxPages {
			break
		}
		// 缩小上限时先清理过期汇总，再淘汰连接明细和仍在保留期内的汇总。
		if c.prunedBefore != cutoff {
			if err := c.trimStoredSummary(cutoff, false); err != nil {
				return err
			}
			c.prunedBefore = cutoff
			continue
		}
		removed, err := evictOldestTraffic(db)
		if err != nil {
			return err
		}
		if removed {
			continue
		}
		oldest, err := c.oldestSummary(cutoff, c.state.PrunedThrough, false)
		if err != nil {
			return err
		}
		if oldest == "" {
			return errors.New("无法将数据库缩小到流量存储上限")
		}
		if err := c.trimStoredSummary(oldest, true); err != nil {
			return err
		}
	}
	if err := db.QueryRow(fmt.Sprintf("PRAGMA max_page_count=%d", maxPages)).Scan(&pages); err != nil {
		return err
	}
	if pages != maxPages {
		return errors.New("无法设置流量存储上限")
	}
	c.dbLimit = c.policy.maxBytes
	return nil
}

func (c *trafficCollector) trimStoredSummary(boundary string, inclusive bool) error {
	tx, err := c.store.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	operator := "<"
	if inclusive {
		operator = "<="
	}
	var last string
	if err := tx.QueryRow("SELECT coalesce(max(bucket),'') FROM traffic_usage WHERE bucket"+operator+"?", boundary).Scan(&last); err != nil {
		return err
	}
	if last == "" {
		return nil
	}
	if _, err := tx.Exec("DELETE FROM traffic_usage WHERE bucket<=?", last); err != nil {
		return err
	}
	// 保留数据库中的检查点，避免将尚未提交的采样标记成已保存。
	var snapshot trafficState
	var payload []byte
	if err := tx.QueryRow("SELECT value FROM app_state WHERE key=?", stateTrafficCheckpoint).Scan(&payload); err != nil {
		return err
	}
	if err := json.Unmarshal(payload, &snapshot); err != nil {
		return err
	}
	snapshot.PrunedThrough = max(snapshot.PrunedThrough, last)
	if err := writeTrafficCheckpoint(tx, snapshot); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	c.state.PrunedThrough = snapshot.PrunedThrough
	return nil
}
