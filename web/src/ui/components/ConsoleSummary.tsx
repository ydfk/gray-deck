import { Link } from 'react-router-dom'
import { useTrafficReport } from '@/api/queries'
import { useI18n } from '@/i18n/I18nProvider'
import type { Subscription } from '@/types/api'
import { totalBytes, useTrafficFormatter } from './traffic/format'

export function ConsoleSummary({ status, running, subscriptions }: {
  status?: string
  running: boolean
  subscriptions?: Subscription[]
}) {
  const { t } = useI18n()
  const query = useTrafficReport()
  const formatBytes = useTrafficFormatter()
  return (
    <dl className="console-summary">
      <div>
        <dt>{t('system.runtimeStatus')}</dt>
        <dd className="traffic-status"><i data-running={running} />{status || '—'}</dd>
      </div>
      <div>
        <dt>{t('traffic.enabledSubscriptions')}</dt>
        <dd>{subscriptions ? `${subscriptions.filter((item) => item.enabled).length} / ${subscriptions.length}` : '—'}</dd>
      </div>
      <div>
        <dt>{t('traffic.cycleTotal')}</dt>
        <dd>
          <Link to="/traffic" aria-label={t('traffic.overviewLink')} title={t('traffic.overviewLink')}>
            {query.data ? formatBytes(totalBytes(query.data.totals)) : '—'} <span aria-hidden="true">↗</span>
          </Link>
        </dd>
      </div>
    </dl>
  )
}
