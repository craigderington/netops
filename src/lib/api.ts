import type {
  AlertEvent,
  AlertRule,
  HistorySnapshot,
  HostInfo,
  LazyTunnelInfo,
  PacketStats,
  ThreatIntelReport,
} from './types'

export function getApiBaseUrl(): string {
  if (import.meta.env.VITE_BACKEND_API_URL) {
    return String(import.meta.env.VITE_BACKEND_API_URL).replace(/\/+$/, '')
  }
  const wsUrl = String(import.meta.env.VITE_BACKEND_WS_URL || 'ws://localhost:8081/ws')
  try {
    const parsed = new URL(wsUrl)
    const protocol = parsed.protocol === 'wss:' ? 'https:' : 'http:'
    return `${protocol}//${parsed.host}`
  } catch {
    return 'http://localhost:8081'
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  if (!response.ok) {
    const text = await response.text().catch(() => response.statusText)
    throw new Error(text || `HTTP ${response.status}`)
  }
  return response.json() as Promise<T>
}

export const api = {
  getAlertRules: () => requestJson<AlertRule[]>('/api/alerts/rules'),
  createAlertRule: (rule: Omit<AlertRule, 'id'> & { id?: string }) =>
    requestJson<AlertRule>('/api/alerts/rules', {
      method: 'POST',
      body: JSON.stringify(rule),
    }),
  deleteAlertRule: (id: string) =>
    requestJson<{ status: string }>(`/api/alerts/rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getAlerts: () => requestJson<AlertEvent[]>('/api/alerts'),
  acknowledgeAlert: (id: string) =>
    requestJson<{ status: string }>(`/api/alerts/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
    }),
  lookupThreatIntel: (ip: string) =>
    requestJson<ThreatIntelReport>(`/api/threat-intel/${encodeURIComponent(ip)}`),
  getHistory: (limit = 100) =>
    requestJson<HistorySnapshot[]>(`/api/history?limit=${limit}`),
  clearHistory: () =>
    requestJson<{ status: string }>('/api/history', { method: 'DELETE' }),
  getHosts: () => requestJson<HostInfo[]>('/api/hosts'),
  getLazyTunnels: () => requestJson<LazyTunnelInfo[]>('/api/lazytunnel/tunnels'),
  getPacketStats: () => requestJson<PacketStats>('/api/packets/stats'),
}
