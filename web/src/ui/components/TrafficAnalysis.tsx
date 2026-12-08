import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { apiGet } from '@/api/client'
import { useI18n } from '@/i18n/I18nProvider'
import type { TrafficAnalysisReport, TrafficAnalysisRow, TrafficGroup, TrafficSubject } from '@/types/api'
import { TrafficTrend } from './traffic/TrafficTrend'
import { subjectKey, totalBytes } from './traffic/format'

type FormatBytes = (value: number) => string

function TrafficRanking({ title, items, formatBytes, onSelect }: {
  title: string
  items: TrafficAnalysisRow[]
  formatBytes: FormatBytes
  onSelect: (value: string) => void
}) {
  const { t } = useI18n()
  const biggest = Math.max(1, ...items.map(totalBytes))
  return (
    <section className="traffic-ranking">
      <h3>{title}</h3>
      <ul>
        {items.map((item) => (
          <li key={item.key}>
            {item.key ? <button type="button" className="traffic-drilldown" title={item.label} onClick={() => onSelect(item.key)}>{item.label}</button>
              : <span>{t('traffic.unknown')}</span>}
            <strong>{formatBytes(totalBytes(item))}</strong>
            <progress max={biggest} value={totalBytes(item)} aria-hidden="true" />
          </li>
        ))}
      </ul>
    </section>
  )
}

function AccessRanking({ accesses, formatBytes }: { accesses: TrafficAnalysisReport['accesses']; formatBytes: FormatBytes }) {
  const { t } = useI18n()
  return (
    <section className="traffic-access-ranking">
      <header className="traffic-section-heading"><h2>{t('traffic.analysisAccesses')}</h2></header>
      <div className="traffic-client-scroll" tabIndex={0} role="region" aria-label={t('traffic.analysisAccesses')}>
        <table className="table traffic-analysis-table">
          <thead>
            <tr>
              <th scope="col">{t('traffic.analysisRange')}</th>
              <th scope="col">{t('traffic.connectionTarget')}</th>
              <th scope="col">{t('traffic.connectionType')}</th>
              <th scope="col">{t('traffic.connectionRoute')}</th>
              <th scope="col" aria-sort="descending">{t('traffic.total')}</th>
            </tr>
          </thead>
          <tbody>
            {accesses.map(({ connection, first, last, ...usage }) => (
              <tr key={connection.id}>
                <td>
                  <time dateTime={first}>{first.slice(0, 16).replace('T', ' ')}</time>
                  {first !== last ? <div className="table-secondary"><time dateTime={last}>{last.slice(0, 16).replace('T', ' ')}</time></div> : null}
                </td>
                <td>
                  <div className="table-primary">{connection.host || connection.sniffHost || connection.destinationIP || '—'}</div>
                  {connection.destinationPort ? <div className="table-secondary">{t('traffic.analysisPort')} {connection.destinationPort}</div> : null}
                </td>
                <td>{[connection.network?.toUpperCase(), connection.inboundType].filter(Boolean).join(' / ') || '—'}</td>
                <td>
                  <div className="table-primary">{connection.node || '—'}</div>
                  {connection.route && connection.route.length > 1 ? <div className="table-secondary">{connection.route.join(' → ')}</div> : null}
                </td>
                <td className="traffic-connection-usage">
                  <strong>{formatBytes(totalBytes(usage))}</strong>
                  <div className="table-secondary">↑ {formatBytes(usage.upload)} · ↓ {formatBytes(usage.download)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

type Props = {
  period: string
  group: TrafficGroup
  subjects: TrafficSubject[]
  selection: string
  day: string
  onSelect: (value: string) => void
  onDay: (day: string) => void
  formatBytes: FormatBytes
}

type BreakdownProps = Pick<Props, 'period' | 'group' | 'day' | 'onDay' | 'formatBytes'> & { subject?: TrafficSubject }

function Breakdown({ subject, period, group, day, onDay, formatBytes }: BreakdownProps) {
  const { t } = useI18n()
  const [hour, setHour] = useState('')
  const [protocol, setProtocol] = useState('')
  const [target, setTarget] = useState('')
  const [node, setNode] = useState('')
  const params = new URLSearchParams({ period, groupBy: group, kind: subject?.kind ?? '', subject: subject?.name ?? '', day, hour, protocol, target, node })
  const query = useQuery({
    queryKey: ['traffic-analysis', params.toString()],
    queryFn: ({ signal }) => apiGet<TrafficAnalysisReport>(`/api/traffic/analysis?${params}`, signal),
    staleTime: 5_000,
    refetchInterval: 30_000,
  })
  const report = query.data

  function clearFilters() {
    onDay('')
    setHour('')
    setProtocol('')
    setTarget('')
    setNode('')
  }

  function drillDown(value: string) {
    if (day) {
      setHour(value)
    } else {
      onDay(value)
    }
  }

  return (
    <>
      <div className="traffic-analysis-scope">
        <strong>{t('traffic.analysisRange')}</strong>
        {day ? <button type="button" className="traffic-scope-reset" onClick={() => {
          onDay('')
          setHour('')
        }}>{t('traffic.period')}</button> : <span>{t('traffic.period')}</span>}
        {day ? <button type="button" className="traffic-scope-reset" disabled={!hour} onClick={() => setHour('')}>{day}</button> : null}
        {hour ? <span>{hour.slice(11, 16)} {hour.slice(19)}</span> : null}
        {protocol ? <span>{protocol.toUpperCase()}</span> : null}
        {target ? <span>{target}</span> : null}
        {node ? <span>{node}</span> : null}
        {day || protocol || target || node ? (
          <button type="button" className="secondary-pill" onClick={clearFilters}>{t('traffic.analysisReset')}</button>
        ) : null}
      </div>
      {query.isPending ? <p className="traffic-loading" role="status">{t('common.loading')}</p> : null}
      {query.isError ? (
        <div className="status-notice status-notice-error" role="alert">
          {t('traffic.analysisError')}{' '}
          <button type="button" className="secondary-pill" onClick={() => query.refetch()}>{t('traffic.retry')}</button>
        </div>
      ) : null}
      {report?.disabled ? <p className="traffic-ranking-empty">{t('traffic.connectionsDisabled')}</p> : null}
      {report && !report.disabled ? (
        <>
          {report.storageError ? <p className="status-notice status-notice-error" role="alert">{t('traffic.connectionSaveFailed')}</p> : null}
          <p className="traffic-analysis-coverage">{subject ? t('traffic.analysisTracked', {
            tracked: formatBytes(totalBytes(report.totals)), summary: formatBytes(totalBytes(subject)),
          }) : t('traffic.analysisTrackedAll', { tracked: formatBytes(totalBytes(report.totals)) })}</p>
          {report.timeline.length === 0 ? <p className="traffic-ranking-empty">{t('traffic.analysisEmpty')}</p> : (
            <>
              <TrafficTrend title={t(hour ? 'traffic.analysisMinutes' : day ? 'traffic.analysisHours' : 'traffic.analysisDays')}
                points={report.timeline.map((item) => ({ ...item, axisLabel: day ? item.label.slice(0, 5) : item.label.slice(5) }))}
                formatBytes={formatBytes} onSelect={hour ? undefined : drillDown} />
              <div className="traffic-analysis-grid">
                <TrafficRanking title={t('traffic.analysisProtocols')} items={report.protocols.map((item) => ({ ...item, label: item.label.toUpperCase() }))}
                  formatBytes={formatBytes} onSelect={setProtocol} />
                <TrafficRanking title={t('traffic.analysisTargets')} items={report.targets} formatBytes={formatBytes} onSelect={setTarget} />
                <TrafficRanking title={t('traffic.analysisNodes')} items={report.nodes} formatBytes={formatBytes} onSelect={setNode} />
              </div>
              <AccessRanking accesses={report.accesses} formatBytes={formatBytes} />
            </>
          )}
        </>
      ) : null}
    </>
  )
}

export function TrafficAnalysis({ period, group, subjects, selection, day, onSelect, onDay, formatBytes }: Props) {
  const { t } = useI18n()
  const subject = subjects.find((item) => subjectKey(item) === selection)
  return (
    <section className="traffic-analysis" aria-label={t('traffic.analysisTitle')}>
      <div className="traffic-filters">
        <label>
          <span>{t('traffic.subject')}</span>
          <select className="table-input" value={subject ? selection : ''} onChange={(event) => onSelect(event.target.value)}>
            <option value="">{t('traffic.allSubjects')}</option>
            {subjects.map((item) => {
              const key = subjectKey(item)
              return <option key={key} value={key}>{item.name || t('traffic.unknown')}</option>
            })}
          </select>
        </label>
      </div>
      <Breakdown key={`${period}:${group}:${selection}`} subject={subject} period={period} group={group} day={day} onDay={onDay} formatBytes={formatBytes} />
    </section>
  )
}
