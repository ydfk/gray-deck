import { useRef, useState } from 'react'
import { useTrafficReport } from '@/api/queries'
import { useI18n } from '@/i18n/I18nProvider'
import type { MessageKey } from '@/i18n/messages'
import type { TrafficGroup } from '@/types/api'
import { TrafficAnalysis } from '@/ui/components/TrafficAnalysis'
import { TrafficConnections } from '@/ui/components/TrafficConnections'
import { TrafficSummary } from '@/ui/components/traffic/TrafficSummary'
import { useTrafficFormatter } from '@/ui/components/traffic/format'

const views = {
  summary: 'traffic.summary',
  analysis: 'traffic.analysisTitle',
  connections: 'traffic.connections',
} satisfies Record<string, MessageKey>
type View = keyof typeof views

export function Component() {
  const { t } = useI18n()
  const [period, setPeriod] = useState('')
  const [group, setGroup] = useState<TrafficGroup>('user')
  const [view, setView] = useState<View>('summary')
  const [selection, setSelection] = useState({ subject: '', day: '' })
  const analysisButton = useRef<HTMLButtonElement>(null)
  const query = useTrafficReport(period, group)
  const periods = query.data
  const report = query.isPlaceholderData ? undefined : query.data
  const formatBytes = useTrafficFormatter()

  function openAnalysis(subject: string, day: string) {
    setSelection({ subject, day })
    setView('analysis')
    analysisButton.current?.focus()
  }

  return (
    <div className="traffic-workspace">
      <div className="traffic-control-bar">
        <div className="traffic-period-heading">
          <strong>{report ? `${report.period.start} → ${report.period.end}` : t('traffic.period')}</strong>
          {report ? (
            <div className="traffic-period-meta">
              <span className="traffic-status"><i data-running={report.sampling} />{t(report.sampling ? 'traffic.sampling' : 'traffic.pausedLabel')}</span>
              {report.lastSampleAt ? <span>{t('traffic.sampledAt', { time: report.lastSampleAt })}</span> : null}
              <span>{report.timezone}</span>
            </div>
          ) : null}
        </div>
        <div className="traffic-filters">
          <label>
            <span id="traffic-period-label">{t('traffic.period')}</span>
            <select className="table-input" aria-labelledby="traffic-period-label" value={period} onChange={(event) => {
              setPeriod(event.target.value)
              setSelection({ subject: '', day: '' })
            }}>
              <option value="">{t(periods && !periods.periodOpen ? 'traffic.latest' : 'traffic.current')}</option>
              {periods?.periods.filter((item) => item.id !== periods.currentPeriod).map((item) => (
                <option key={item.id} value={item.id}>{item.start.slice(0, 10)} → {item.end.slice(0, 10)}</option>
              ))}
              {period && !periods?.periods.some((item) => item.id === period && item.id !== periods.currentPeriod)
                ? <option value={period}>{period}</option>
                : null}
            </select>
          </label>
          <label>
            <span id="traffic-group-label">{t('traffic.group')}</span>
            <select className="table-input" aria-labelledby="traffic-group-label" value={group} onChange={(event) => {
              setGroup(event.target.value === 'ip' ? 'ip' : 'user')
              setSelection({ subject: '', day: '' })
            }}>
              <option value="user">{t('traffic.user')}</option>
              <option value="ip">{t('traffic.ip')}</option>
            </select>
          </label>
        </div>
      </div>

      <nav className="traffic-views" aria-label={t('nav.traffic')}>
        {(Object.keys(views) as View[]).map((key) => (
          <button key={key} type="button" ref={key === 'analysis' ? analysisButton : undefined}
            aria-pressed={view === key} onClick={() => setView(key)}>{t(views[key])}</button>
        ))}
      </nav>

      {query.isError ? (
        <div className="status-notice status-notice-error" role="alert">
          {t('traffic.loadFailed')}{' '}
          <button type="button" className="secondary-pill" onClick={() => query.refetch()}>{t('traffic.retry')}</button>
        </div>
      ) : null}
      {query.isPending || query.isPlaceholderData ? <p className="traffic-loading" role="status">{t('common.loading')}</p> : null}
      {report ? (
        <>
          {report.storageError ? <p className="status-notice status-notice-error" role="alert">{t('traffic.storageError')}</p> : null}
          {report.period.partial ? <p className="status-notice">{t('traffic.partial')}</p> : null}
          {view === 'summary' ? (
            <TrafficSummary key={`${report.period.id}:${group}`} report={report} formatBytes={formatBytes}
              onSubject={(subject) => openAnalysis(subject, '')} onDay={(day) => openAnalysis('', day)} />
          ) : null}
          {view === 'analysis' ? (
            <TrafficAnalysis period={report.period.id} group={group} subjects={report.items}
              selection={selection.subject} day={selection.day}
              onSelect={(subject) => setSelection((current) => ({ ...current, subject }))}
              onDay={(day) => setSelection((current) => ({ ...current, day }))} formatBytes={formatBytes} />
          ) : null}
          {view === 'connections' ? (
            <TrafficConnections key={`${report.period.id}:${group}`} period={report.period.id}
              group={group} subjects={report.items} formatBytes={formatBytes} />
          ) : null}
          <details className="traffic-policy">
            <summary>{t('traffic.dataPolicy')}</summary>
            <p>{t('traffic.description')}</p>
            <p>{t('traffic.grouping')}</p>
            <p>{t('traffic.cycle', { start: report.cycleStart, end: report.cycleEnd, timezone: report.timezone })}</p>
            <p>{t('traffic.retention', { months: report.retentionMonths, size: report.maxSizeMiB })}</p>
            <p>{t('traffic.databaseUsage', { used: formatBytes(report.databaseBytes), limit: formatBytes(report.maxSizeMiB * 1024 ** 2) })}</p>
          </details>
        </>
      ) : null}
    </div>
  )
}
