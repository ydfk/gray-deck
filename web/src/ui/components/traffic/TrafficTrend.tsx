import { useState, type CSSProperties } from 'react'
import { useI18n } from '@/i18n/I18nProvider'
import type { TrafficAnalysisRow, TrafficReport } from '@/types/api'
import { totalBytes } from './format'

export type TrendPoint = TrafficAnalysisRow & { axisLabel: string; unrecorded?: boolean }

export function calendarTrend(report: TrafficReport): TrendPoint[] {
  const dates = new Map(report.timeline.map((item) => [item.key, item]))
  const dayMs = 86_400_000
  const start = Date.parse(`${report.period.start.slice(0, 10)}T00:00:00Z`)
  const endDay = Date.parse(`${report.period.end.slice(0, 10)}T00:00:00Z`)
  const end = report.period.end.endsWith(' 00:00') ? endDay : endDay + dayMs
  const points: TrendPoint[] = []
  for (let day = start; day < end; day += dayMs) {
    const key = new Date(day).toISOString().slice(0, 10)
    const entry = dates.get(key)
    points.push({
      key, label: key, axisLabel: key.slice(5),
      upload: entry?.upload ?? 0, download: entry?.download ?? 0, unrecorded: !entry,
    })
  }
  return points
}

type Props = {
  title: string
  points: TrendPoint[]
  formatBytes: (value: number) => string
  onSelect?: (key: string) => void
}

export function TrafficTrend({ title, points, formatBytes, onSelect }: Props) {
  const { t } = useI18n()
  const [inspected, setInspected] = useState('')
  let recent: TrendPoint | undefined
  for (const point of points) {
    if (!point.unrecorded) recent = point
  }
  const current = points.find((point) => point.key === inspected) ?? recent
  const max = points.reduce((peak, point) => Math.max(peak, totalBytes(point)), 0)
  const step = Math.max(1, 2 ** (Math.floor(Math.log2(max || 1)) - 1))
  const scale = Math.max(4, Math.ceil(max / step) * step)
  const stride = Math.max(1, Math.ceil(points.length / 6))
  return (
    <section className="traffic-trend" aria-label={title}>
      <header className="traffic-section-heading">
        <h2>{title}</h2>
        <div className="traffic-legend">
          <span><i className="traffic-swatch traffic-download" />{t('traffic.download')}</span>
          <span><i className="traffic-swatch traffic-upload" />{t('traffic.upload')}</span>
        </div>
      </header>
      {max === 0 ? <p className="traffic-chart-empty">{t('traffic.empty')}</p> : (
        <>
          <div className="traffic-chart-readout">
            <strong>{current?.label}</strong>
            {current ? <span>{t('traffic.download')} {formatBytes(current.download)} · {t('traffic.upload')} {formatBytes(current.upload)}</span> : null}
          </div>
          <div className="traffic-chart">
            <div className="traffic-axis" aria-hidden="true">
              {[scale, scale * 0.75, scale * 0.5, scale * 0.25, 0].map((mark) => (
                <span key={mark}>{formatBytes(mark)}</span>
              ))}
            </div>
            <div className="traffic-plot-scroll">
              <div className="traffic-plot" style={{ '--traffic-points': points.length } as CSSProperties}>
                {points.map((point, index) => {
                  const label = `${point.label} · ${t('traffic.download')} ${formatBytes(point.download)} · ${t('traffic.upload')} ${formatBytes(point.upload)}`
                  const bar = (
                    <span className="traffic-bar-stack" aria-hidden="true">
                      <span className="traffic-upload" style={{ height: `${point.upload / scale * 100}%` }} />
                      <span className="traffic-download" style={{ height: `${point.download / scale * 100}%` }} />
                    </span>
                  )
                  return (
                    <div className="traffic-plot-column" key={point.key}>
                      {point.unrecorded ? <div className="traffic-empty-column" /> : (
                        <button className={point.key === current?.key ? 'traffic-bar active' : 'traffic-bar'} type="button"
                          aria-label={label} title={label} onFocus={() => setInspected(point.key)}
                          onPointerEnter={() => setInspected(point.key)} onClick={() => {
                            setInspected(point.key)
                            onSelect?.(point.key)
                          }}>
                          {bar}
                        </button>
                      )}
                      <span className="traffic-plot-tick" aria-hidden="true">{index % stride === 0 ? point.axisLabel : ''}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
