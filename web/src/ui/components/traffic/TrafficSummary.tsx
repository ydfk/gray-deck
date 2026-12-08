import { useMemo, useState } from 'react'
import { useI18n } from '@/i18n/I18nProvider'
import type { TrafficReport, TrafficSubject } from '@/types/api'
import { calendarTrend, TrafficTrend } from './TrafficTrend'
import { subjectKey, totalBytes } from './format'

const pageSize = 12
type SortColumn = 'total' | 'upload' | 'download'
const sortColumns: SortColumn[] = ['upload', 'download', 'total']

function columnValue(item: TrafficSubject, column: SortColumn) {
  return column === 'total' ? totalBytes(item) : item[column]
}

type Props = {
  report: TrafficReport
  formatBytes: (value: number) => string
  onSubject: (key: string) => void
  onDay: (day: string) => void
}

function ClientRanking({ report, formatBytes, onSubject }: Omit<Props, 'onDay'>) {
  const { locale, t } = useI18n()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [{ column, ascending }, setSort] = useState({ column: 'total' as SortColumn, ascending: false })
  const unknownName = t('traffic.unknown')
  const items = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(locale)
    const matches = report.items.filter((item) => (item.name || unknownName).toLocaleLowerCase(locale).includes(query))
    if (column !== 'total' || ascending) {
      matches.sort((a, b) => (ascending ? 1 : -1) * (columnValue(a, column) - columnValue(b, column)))
    }
    return matches
  }, [ascending, column, locale, report.items, search, unknownName])
  const percent = useMemo(() => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }), [locale])
  const lastPage = Math.max(0, Math.ceil(items.length / pageSize) - 1)
  const currentPage = Math.min(lastPage, page)
  const rows = items.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const total = totalBytes(report.totals)

  return (
    <section className="traffic-client-ranking">
      <header className="traffic-section-heading">
        <div>
          <h2>{t('traffic.clients')}</h2>
          <p>{t('traffic.clientCount', { count: report.items.length })}</p>
        </div>
        {report.items.length > 0 ? (
          <input className="table-input" type="search" aria-label={t('traffic.clientSearch')} placeholder={t('traffic.clientSearch')}
            value={search} onChange={(event) => {
              setSearch(event.target.value)
              setPage(0)
            }} />
        ) : null}
      </header>
      {rows.length === 0 ? <p className="traffic-ranking-empty">{t(report.items.length ? 'traffic.noClients' : 'traffic.empty')}</p> : (
        <div className="traffic-client-scroll" tabIndex={0} role="region" aria-label={t('traffic.clients')}>
          <table className="table traffic-table">
            <thead>
              <tr>
                <th scope="col">{t('traffic.subject')}</th>
                {sortColumns.map((key) => (
                  <th key={key} scope="col" aria-sort={key === column ? ascending ? 'ascending' : 'descending' : undefined}>
                    <button className="traffic-sort" type="button" onClick={() => {
                      setSort({ column: key, ascending: key === column && !ascending })
                      setPage(0)
                    }}>{t(`traffic.${key}`)}{key === column ? <span aria-hidden="true">{ascending ? '↑' : '↓'}</span> : null}</button>
                  </th>
                ))}
                <th scope="col">{t('traffic.share')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const key = subjectKey(item)
                const share = total ? totalBytes(item) / total : 0
                return (
                  <tr key={key}>
                    <td>
                      <button type="button" className="traffic-drilldown traffic-client-name" title={item.name || unknownName}
                        onClick={() => onSubject(key)}>{item.name || unknownName}</button>
                      {item.kind !== 'unknown' ? <div className="table-secondary">{t(`traffic.${item.kind}`)}</div> : null}
                    </td>
                    <td>{formatBytes(item.upload)}</td>
                    <td>{formatBytes(item.download)}</td>
                    <td><strong>{formatBytes(totalBytes(item))}</strong></td>
                    <td><span className="traffic-share"><i aria-hidden="true"><span style={{ width: `${share * 100}%` }} /></i>{percent.format(share)}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {lastPage > 0 ? (
        <nav className="traffic-connection-pagination traffic-client-pages" aria-label={t('traffic.clients')}>
          <button className="secondary-pill" type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{t('traffic.previousPage')}</button>
          <span>{t('traffic.connectionPage', { page: currentPage + 1 })}</span>
          <button className="secondary-pill" type="button" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>{t('traffic.nextPage')}</button>
        </nav>
      ) : null}
    </section>
  )
}

export function TrafficSummary({ report, formatBytes, onSubject, onDay }: Props) {
  const { t } = useI18n()
  return (
    <>
      <dl className="traffic-metrics">
        <div><dt>{t('traffic.cycleTotal')}</dt><dd>{formatBytes(totalBytes(report.totals))}</dd></div>
        <div><dt><i className="traffic-swatch traffic-download" />{t('traffic.download')}</dt><dd>{formatBytes(report.totals.download)}</dd></div>
        <div><dt><i className="traffic-swatch traffic-upload" />{t('traffic.upload')}</dt><dd>{formatBytes(report.totals.upload)}</dd></div>
      </dl>
      <TrafficTrend title={t('traffic.trend')} points={calendarTrend(report)} formatBytes={formatBytes} onSelect={onDay} />
      <ClientRanking report={report} formatBytes={formatBytes} onSubject={onSubject} />
    </>
  )
}
