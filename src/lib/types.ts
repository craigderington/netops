// Core network topology types for NetOps Visual

export type DeviceType = 'server' | 'firewall' | 'router' | 'switch' | 'endpoint' | 'load-balancer'

export type SecurityZoneType = 'dmz' | 'internal' | 'public' | 'private'

export type NodeStatus = 'online' | 'offline' | 'warning' | 'critical'

export type ConnectionType = 'ssh' | 'http' | 'https' | 'database' | 'vpn'

export type ConnectionStatus = 'active' | 'inactive' | 'degraded'

export type WSStatus = 'connecting' | 'connected' | 'disconnected'

export interface Location {
  lat: number
  lng: number
}

export interface NetworkMetrics {
  cpu: number // percentage 0-100
  memory: number // percentage 0-100
  bandwidth: number // Mbps
  connections: number // active connection count
}

export interface NetworkNode {
  id: string
  type: DeviceType
  name: string
  location: Location
  ipAddress: string
  securityZone?: SecurityZoneType
  status: NodeStatus
  metrics?: NetworkMetrics
  owner?: string
  asn?: string
  connections?: number
  process?: string
  protocol?: string
  remotePort?: number
  hostId?: string
  hostIds?: string[]
  threatScore?: number
  firstSeen?: string
  lastSeen?: string
  metadata?: Record<string, unknown>
}

export interface Connection {
  id: string
  from: string // node id
  to: string // node id
  type: ConnectionType
  latency: number // milliseconds
  bandwidth: number // Mbps
  status: ConnectionStatus
}

export interface SecurityZone {
  id: string
  name: string
  type: SecurityZoneType
  polygon: [number, number][] // [lng, lat] coordinates
  rules: string[]
}

export interface ThreatEvent {
  id: string
  type: 'failed-login' | 'port-scan' | 'ddos' | 'intrusion'
  timestamp: string
  nodeId: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  message: string
}

export interface NetworkTopology {
  name: string
  nodes: NetworkNode[]
  connections: Connection[]
  securityZones: SecurityZone[]
  threatEvents?: ThreatEvent[]
}

export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical'

export type AlertRuleMetric =
  | 'connections_gt'
  | 'node_offline'
  | 'new_node'
  | 'threat_severity'
  | 'port_match'

export interface AlertRule {
  id: string
  name: string
  enabled: boolean
  metric: AlertRuleMetric
  threshold?: number
  value?: string
  severity: AlertSeverity
}

export interface AlertEvent {
  id: string
  ruleId: string
  ruleName: string
  severity: AlertSeverity
  message: string
  nodeId?: string
  timestamp: string
  acknowledged: boolean
}

export interface ThreatIntelReport {
  ip: string
  score: number
  severity: AlertSeverity
  sources: string[]
  categories: string[]
  reportsCount: number
  abuseConfidence?: number
  vtMalicious?: number
  vtSuspicious?: number
  checkedAt: string
  configured: boolean
  note?: string
}

export interface HostInfo {
  id: string
  name: string
  ipAddress: string
  lat: number
  lng: number
  status: 'online' | 'offline'
  lastSeen: string
  nodeCount: number
}

export interface PacketStats {
  totalRxBytes: number
  totalTxBytes: number
  rxMbps: number
  txMbps: number
  activeFlows: number
  totalRetransmits: number
  captureMode: string
  updatedAt: string
}

export interface HistorySnapshot {
  id: string
  timestamp: string
  hostId?: string
  nodes: NetworkNode[]
  connections: Connection[]
  threatEvents: ThreatEvent[]
}

export interface LazyTunnelInfo {
  name: string
  localPort: number
  remoteHost: string
  remotePort: number
  sshHost: string
  sshPort: number
  status: 'online' | 'offline'
  latencyMs: number
}

export interface WSMessage {
  type:
    | 'initial_state'
    | 'node_add'
    | 'node_update'
    | 'node_remove'
    | 'connections_update'
    | 'threat_add'
    | 'alert_triggered'
    | 'hosts_update'
    | 'packet_stats'
  node?: NetworkNode
  nodes?: NetworkNode[]
  connections?: Array<{
    from: string
    to: string
    type?: ConnectionType
    latency?: number
    bandwidth?: number
  }>
  threats?: ThreatEvent[]
  threat?: ThreatEvent
  alert?: AlertEvent
  hosts?: HostInfo[]
  packetStats?: PacketStats
  id?: string
}
