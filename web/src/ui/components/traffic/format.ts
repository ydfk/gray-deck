import { useMemo } from 'react'
import { useI18n } from '@/i18n/I18nProvider'
import type { TrafficBytes, TrafficSubject } from '@/types/api'

const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']

export function useTrafficFormatter() {
  const { locale } = useI18n()
  return useMemo(() => {
    const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
    return (bytes: number) => {
      let unit = 0
      while (bytes >= 1024 && unit < units.length - 1) {
        bytes /= 1024
        unit++
      }
      return `${numberFormat.format(bytes)} ${units[unit]}`
    }
  }, [locale])
}

export function totalBytes(usage: TrafficBytes) {
  return usage.upload + usage.download
}

export function subjectKey(subject: TrafficSubject) {
  return `${subject.kind}:${subject.name}`
}
