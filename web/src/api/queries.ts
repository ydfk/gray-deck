import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiGet } from './client'
import type { AuthStatus, LogListResponse, SubscriptionListResponse, SystemStatus, TrafficGroup, TrafficReport } from '@/types/api'

export function useAuthStatus() {
  return useQuery({
    queryKey: ['auth-status'],
    queryFn: () => apiGet<AuthStatus>('/api/auth/status'),
  })
}

export function useSystemStatus() {
  return useQuery({
    queryKey: ['system-status'],
    queryFn: () => apiGet<SystemStatus>('/api/system/status'),
    refetchInterval: 30_000,
  })
}

export function useSubscriptions() {
  return useQuery({
    queryKey: ['subscriptions'],
    queryFn: () => apiGet<SubscriptionListResponse>('/api/subscriptions'),
    refetchInterval: 30_000,
  })
}

export function useLogs() {
  return useQuery({
    queryKey: ['logs'],
    queryFn: () => apiGet<LogListResponse>('/api/logs'),
    refetchInterval: 2000,
  })
}

export function useTrafficReport(period = '', group: TrafficGroup = 'user') {
  const params = new URLSearchParams({ period, groupBy: group })
  return useQuery({
    queryKey: ['traffic', period, group],
    queryFn: ({ signal }) => apiGet<TrafficReport>(`/api/traffic?${params}`, signal),
    placeholderData: keepPreviousData,
    refetchInterval: period ? false : 10_000,
    staleTime: 5_000,
  })
}
