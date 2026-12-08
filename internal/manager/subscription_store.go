package manager

import (
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"strings"

	"mihomo-manager/internal/model"
)

const stateSubscriptionRows = "subscriptions-rows-imported"

const subscriptionSchema = `
CREATE TABLE IF NOT EXISTS subscriptions (
	position INTEGER PRIMARY KEY,
	id TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	url TEXT NOT NULL,
	enabled INTEGER NOT NULL,
	sync_interval TEXT NOT NULL,
	last_sync_at TEXT NOT NULL,
	last_sync_trigger TEXT NOT NULL,
	last_success TEXT NOT NULL,
	last_failure_reason TEXT NOT NULL,
	status TEXT NOT NULL,
	preview_available INTEGER NOT NULL
);
`

func (s *stateStore) loadSubscriptions(path string) ([]model.Subscription, error) {
	_, migrated, err := s.get(stateSubscriptionRows)
	if err != nil {
		return nil, err
	}
	if !migrated {
		if err := s.migrateSubscriptions(path); err != nil {
			return nil, err
		}
	}

	rows, err := s.db.Query(`
		SELECT id,name,url,enabled,sync_interval,last_sync_at,last_sync_trigger,last_success,last_failure_reason,status,preview_available
		FROM subscriptions ORDER BY position`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]model.Subscription, 0)
	for rows.Next() {
		var item model.Subscription
		if err := rows.Scan(&item.ID, &item.Name, &item.URL, &item.Enabled, &item.SyncInterval,
			&item.LastSyncAt, &item.LastSyncTrigger, &item.LastSuccess, &item.LastFailureReason, &item.Status, &item.PreviewAvailable); err != nil {
			return nil, err
		}
		interval, intervalErr := parseInterval(item.SyncInterval)
		item.AutoSync = intervalErr == nil && interval > 0
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *stateStore) migrateSubscriptions(path string) error {
	content, found, err := s.get(stateSubscriptions)
	if err != nil {
		return err
	}
	if !found {
		content, err = os.ReadFile(path)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	var items []model.Subscription
	if strings.TrimSpace(string(content)) != "" {
		if err := json.Unmarshal(content, &items); err != nil {
			return err
		}
	}
	return s.write(func() error {
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		marker, err := tx.Exec("INSERT INTO app_state(key,value) VALUES(?,'1') ON CONFLICT(key) DO NOTHING", stateSubscriptionRows)
		if err != nil {
			return err
		}
		if inserted, err := marker.RowsAffected(); err != nil || inserted == 0 {
			return err
		}
		if err := writeSubscriptionRows(tx, items); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM app_state WHERE key=?", stateSubscriptions); err != nil {
			return err
		}
		return tx.Commit()
	})
}

func (s *stateStore) saveSubscriptions(items ...model.Subscription) error {
	if len(items) == 0 {
		return nil
	}
	return s.write(func() error {
		tx, err := s.db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if err := writeSubscriptionRows(tx, items); err != nil {
			return err
		}
		return tx.Commit()
	})
}

func writeSubscriptionRows(tx *sql.Tx, items []model.Subscription) error {
	if len(items) == 0 {
		return nil
	}
	stmt, err := tx.Prepare(`
		INSERT INTO subscriptions(id,name,url,enabled,sync_interval,last_sync_at,last_sync_trigger,last_success,last_failure_reason,status,preview_available)
		VALUES(?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT(id) DO UPDATE SET name=excluded.name, url=excluded.url, enabled=excluded.enabled,
			sync_interval=excluded.sync_interval, last_sync_at=excluded.last_sync_at, last_sync_trigger=excluded.last_sync_trigger,
			last_success=excluded.last_success, last_failure_reason=excluded.last_failure_reason,
			status=excluded.status, preview_available=excluded.preview_available`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for _, item := range items {
		if _, err := stmt.Exec(item.ID, item.Name, item.URL, item.Enabled, item.SyncInterval, item.LastSyncAt,
			item.LastSyncTrigger, item.LastSuccess, item.LastFailureReason, item.Status, item.PreviewAvailable); err != nil {
			return err
		}
	}
	return nil
}
