package manager

import (
	"sort"
	"time"

	"mihomo-manager/internal/model"
)

func (s *Service) TrafficReport(period string, byUser bool) (model.TrafficReport, error) {
	if s.traffic == nil {
		return model.TrafficReport{}, ErrTrafficUnavailable
	}
	return s.traffic.report(time.Now(), period, byUser, s.trafficCoreRunning())
}

func (c *trafficCollector) report(at time.Time, selected string, byUser, coreRunning bool) (model.TrafficReport, error) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	now := at.In(c.location)
	current := c.policy.currentMonth(now)
	currentStart, currentEnd := c.policy.bounds(current)
	currentKey := currentStart.Format(time.DateOnly)
	if selected == "" {
		selected = currentKey
	}
	report := model.TrafficReport{
		CurrentPeriod: currentKey,
		CycleStart:    c.policy.start.String(),
		CycleEnd:      c.policy.end.String(),
		PeriodOpen:    now.Before(currentEnd),
		Retention:     c.policy.retentionMonths,
		MaxSizeMiB:    c.policy.maxBytes / trafficMiB,
		Timezone:      c.location.String(),
		Sampling:      coreRunning && !c.sampleFailed && now.Sub(c.lastSampleAt) < 5*trafficSampleInterval,
		StorageError:  c.storageError,
		Items:         make([]model.TrafficRow, 0),
	}
	if !c.lastSampleAt.IsZero() {
		report.LastSampleAt = c.lastSampleAt.In(c.location).Format(localTimeLayout)
	} else if c.state.SampledAt != nil {
		report.LastSampleAt = c.state.SampledAt.In(c.location).Format(localTimeLayout)
	}

	for _, window := range c.trafficWindows(current) {
		start, end := window.start, window.end
		startKey, endKey := start.Format(trafficKeyLayout), end.Format(trafficKeyLayout)
		period := model.TrafficPeriod{
			ID: start.Format(time.DateOnly), Start: start.Format("2006-01-02 15:04"), End: end.Format("2006-01-02 15:04"),
			Partial: startKey <= c.state.PrunedThrough,
		}
		report.Periods = append(report.Periods, period)
		if period.ID == selected {
			report.Period = period
			var err error
			report.Items, report.Timeline, report.Totals, err = c.usage(startKey, endKey, byUser)
			if err != nil {
				return model.TrafficReport{}, err
			}
		}
	}
	if report.Period.Start == "" {
		return model.TrafficReport{}, ErrTrafficPeriod
	}
	if err := c.store.db.QueryRow("SELECT page_count*page_size FROM pragma_page_count(),pragma_page_size()").Scan(&report.DatabaseBytes); err != nil {
		return model.TrafficReport{}, err
	}
	return report, nil
}

type trafficSubject struct{ kind, name string }

type trafficWindow struct{ start, end time.Time }

func (c *trafficCollector) trafficWindows(current time.Time) []trafficWindow {
	windows := make([]trafficWindow, 0, c.policy.retentionMonths)
	for index := 0; index < c.policy.retentionMonths; index++ {
		start, end := c.policy.bounds(current.AddDate(0, -index, 0))
		if index > 0 && (c.state.StartedAt.IsZero() || !end.After(c.state.StartedAt) || end.Format(trafficKeyLayout) <= c.state.PrunedThrough) {
			break
		}
		windows = append(windows, trafficWindow{start, end})
	}
	return windows
}

func subjectForTraffic(ip, user string, byUser bool) trafficSubject {
	switch {
	case byUser && user != "":
		return trafficSubject{kind: "user", name: user}
	case ip != "":
		return trafficSubject{kind: "ip", name: ip}
	default:
		return trafficSubject{kind: "unknown"}
	}
}

func (c *trafficCollector) usage(start, end string, byUser bool) ([]model.TrafficRow, []model.TrafficAnalysisRow, model.TrafficBytes, error) {
	grouped := make(map[trafficSubject]model.TrafficBytes)
	days := make(map[string]model.TrafficBytes)
	if err := c.readUsage(start, end, byUser, grouped, days); err != nil {
		return nil, nil, model.TrafficBytes{}, err
	}
	for key, bucket := range c.pending {
		if key < start || key >= end || key <= c.state.PrunedThrough {
			continue
		}
		for ip, users := range bucket {
			for user, usage := range users {
				subject := subjectForTraffic(ip, user, byUser)
				grouped[subject] = addTrafficBytes(grouped[subject], usage)
				day := key[:len(time.DateOnly)]
				days[day] = addTrafficBytes(days[day], usage)
			}
		}
	}
	items := make([]model.TrafficRow, 0, len(grouped))
	for subject, usage := range grouped {
		items = append(items, model.TrafficRow{Kind: subject.kind, Name: subject.name, TrafficBytes: usage})
	}
	sort.Slice(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if a.Upload+a.Download != b.Upload+b.Download {
			return a.Upload+a.Download > b.Upload+b.Download
		}
		if a.Kind != b.Kind {
			return a.Kind < b.Kind
		}
		return a.Name < b.Name
	})
	timeline := make([]model.TrafficAnalysisRow, 0, len(days))
	var totals model.TrafficBytes
	for day, usage := range days {
		timeline = append(timeline, model.TrafficAnalysisRow{Key: day, Label: day, TrafficBytes: usage})
		totals = addTrafficBytes(totals, usage)
	}
	sort.Slice(timeline, func(i, j int) bool { return timeline[i].Key < timeline[j].Key })
	return items, timeline, totals, nil
}

func (c *trafficCollector) readUsage(start, end string, byUser bool, grouped map[trafficSubject]model.TrafficBytes, days map[string]model.TrafficBytes) error {
	user := "''"
	if byUser {
		user = "inbound_user"
	}
	rows, err := c.store.db.Query(`
		SELECT 0, CASE WHEN `+user+`<>'' THEN '' ELSE source_ip END, `+user+`, sum(upload), sum(download)
		FROM traffic_usage WHERE bucket>=? AND bucket<? GROUP BY 2,3
		UNION ALL
		SELECT 1, substr(bucket,1,10), '', sum(upload), sum(download)
		FROM traffic_usage WHERE bucket>=? AND bucket<? GROUP BY 2`, start, end, start, end)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var timeline bool
		var key, user string
		var usage model.TrafficBytes
		if err := rows.Scan(&timeline, &key, &user, &usage.Upload, &usage.Download); err != nil {
			return err
		}
		if timeline {
			days[key] = usage
		} else {
			grouped[subjectForTraffic(key, user, byUser)] = usage
		}
	}
	return rows.Err()
}

func addTrafficBytes(a, b model.TrafficBytes) model.TrafficBytes {
	return model.TrafficBytes{Upload: a.Upload + b.Upload, Download: a.Download + b.Download}
}
