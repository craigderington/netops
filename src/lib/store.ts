import { create } from 'zustand'
import type {
  NetworkNode,
  Connection,
  SecurityZone,
  ThreatEvent,
  ConnectionType,
  DeviceType,
  SecurityZoneType,
  WSStatus,
  AlertRule,
  AlertEvent,
  HostInfo,
  PacketStats,
  HistorySnapshot,
  NetworkTopology,
} from './types'
import { sampleTopology } from '@/data/sample-topology'

const DEFAULT_ALERT_RULES: AlertRule[] = [
  {
    id: 'rule-high-conns',
    name: 'High Connection Count',
    enabled: true,
    metric: 'connections_gt',
    threshold: 20,
    severity: 'medium',
  },
  {
    id: 'rule-threat-high',
    name: 'High / Critical Threat Detected',
    enabled: true,
    metric: 'threat_severity',
    value: 'high',
    severity: 'critical',
  },
  {
    id: 'rule-node-offline',
    name: 'Node Offline Alert',
    enabled: true,
    metric: 'node_offline',
    severity: 'low',
  },
]

const MAX_LOCAL_SNAPSHOTS = 120
const MAX_ALERTS = 100

interface NetOpsStore {
  // Core topology state
  nodes: NetworkNode[]
  connections: Connection[]
  selectedNode: NetworkNode | null
  securityZones: SecurityZone[]
  threatEvents: ThreatEvent[]
  wsStatus: WSStatus
  isDemoMode: boolean
  topologyName: string

  // View & UI modes
  is3DMode: boolean
  activeModal: 'none' | 'alerts' | 'import'

  // Multi-host & telemetry
  hosts: HostInfo[]
  selectedHostId: string | null
  packetStats: PacketStats | null

  // Alerts
  alertRules: AlertRule[]
  alerts: AlertEvent[]
  toastAlert: AlertEvent | null

  // History & Replay
  historySnapshots: HistorySnapshot[]
  isReplayMode: boolean
  replayIndex: number

  // Filters
  filteredZone: SecurityZoneType | null
  selectedOwners: string[]
  selectedTypes: DeviceType[]
  searchQuery: string

  // Node operations
  setNodes: (nodes: NetworkNode[]) => void
  addNode: (node: NetworkNode) => void
  updateNode: (id: string, updates: Partial<NetworkNode>) => void
  removeNode: (id: string) => void

  // Connection operations
  addConnection: (from: string, to: string, type: ConnectionType) => void
  removeConnection: (id: string) => void
  setConnections: (
    connections: Array<{
      from: string
      to: string
      type?: ConnectionType
      latency?: number
      bandwidth?: number
    }>
  ) => void

  // Threats, Alerts, Hosts, Packets
  setThreatEvents: (threats: ThreatEvent[]) => void
  addThreatEvent: (threat: ThreatEvent) => void
  setAlertRules: (rules: AlertRule[]) => void
  addAlertRule: (rule: AlertRule) => void
  toggleAlertRule: (id: string) => void
  deleteAlertRule: (id: string) => void
  addAlert: (alert: AlertEvent) => void
  acknowledgeAlert: (id: string) => void
  clearAlerts: () => void
  dismissToast: () => void
  setHosts: (hosts: HostInfo[]) => void
  setSelectedHostId: (hostId: string | null) => void
  setPacketStats: (stats: PacketStats | null) => void

  // History & Replay
  recordSnapshot: () => void
  setHistorySnapshots: (snapshots: HistorySnapshot[]) => void
  enterReplayMode: () => void
  exitReplayMode: () => void
  setReplayIndex: (index: number) => void

  // UI / Mode state
  selectNode: (node: NetworkNode | null) => void
  setWsStatus: (status: WSStatus) => void
  toggle3DMode: () => void
  setActiveModal: (modal: 'none' | 'alerts' | 'import') => void
  filterByZone: (zone: SecurityZoneType | null) => void
  toggleOwnerFilter: (owner: string) => void
  toggleTypeFilter: (type: DeviceType) => void
  setSearchQuery: (query: string) => void
  clearFilters: () => void

  // Topology loading / utility
  loadSampleData: () => void
  importTopology: (topology: NetworkTopology) => void
  exitDemoMode: () => void
  clearNodes: () => void
  clearAll: () => void
}

export const useNetOpsStore = create<NetOpsStore>((set, get) => ({
  nodes: [],
  connections: [],
  selectedNode: null,
  securityZones: [],
  threatEvents: [],
  wsStatus: 'connecting',
  isDemoMode: false,
  topologyName: 'Live Network Discovery',

  is3DMode: false,
  activeModal: 'none',

  hosts: [],
  selectedHostId: null,
  packetStats: null,

  alertRules: DEFAULT_ALERT_RULES,
  alerts: [],
  toastAlert: null,

  historySnapshots: [],
  isReplayMode: false,
  replayIndex: 0,

  filteredZone: null,
  selectedOwners: [],
  selectedTypes: [],
  searchQuery: '',

  setNodes: (nodes) =>
    set((state) => ({
      nodes,
      selectedNode: state.selectedNode
        ? nodes.find((n) => n.id === state.selectedNode?.id) ?? null
        : null,
    })),

  addNode: (node) =>
    set((state) => {
      const exists = state.nodes.some((n) => n.id === node.id)
      if (exists) {
        return {
          nodes: state.nodes.map((n) => (n.id === node.id ? { ...n, ...node } : n)),
          selectedNode:
            state.selectedNode?.id === node.id
              ? { ...state.selectedNode, ...node }
              : state.selectedNode,
        }
      }
      return {
        nodes: [...state.nodes, node],
      }
    }),

  updateNode: (id, updates) =>
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === id ? { ...node, ...updates } : node
      ),
      selectedNode:
        state.selectedNode?.id === id
          ? { ...state.selectedNode, ...updates }
          : state.selectedNode,
    })),

  removeNode: (id) =>
    set((state) => ({
      nodes: state.nodes.filter((node) => node.id !== id),
      connections: state.connections.filter(
        (conn) => conn.from !== id && conn.to !== id
      ),
      selectedNode: state.selectedNode?.id === id ? null : state.selectedNode,
    })),

  addConnection: (from, to, type) =>
    set((state) => {
      const newConnection: Connection = {
        id: `c${Date.now()}`,
        from,
        to,
        type,
        latency: 0,
        bandwidth: 1000,
        status: 'active',
      }
      return {
        connections: [...state.connections, newConnection],
      }
    }),

  removeConnection: (id) =>
    set((state) => ({
      connections: state.connections.filter((conn) => conn.id !== id),
    })),

  setConnections: (wsConnections) =>
    set(() => ({
      connections: wsConnections.map((conn, idx) => ({
        id: `${conn.from}-${conn.to}-${idx}`,
        from: conn.from,
        to: conn.to,
        type: conn.type ?? 'https',
        latency: conn.latency ?? 0,
        bandwidth: conn.bandwidth ?? 0,
        status: 'active',
      })),
    })),

  setThreatEvents: (threatEvents) => set(() => ({ threatEvents })),

  addThreatEvent: (threat) =>
    set((state) => {
      const exists = state.threatEvents.some((t) => t.id === threat.id)
      if (exists) return state
      return {
        threatEvents: [threat, ...state.threatEvents].slice(0, 100),
      }
    }),

  setAlertRules: (alertRules) => set(() => ({ alertRules })),

  addAlertRule: (rule) =>
    set((state) => ({
      alertRules: [...state.alertRules, rule],
    })),

  toggleAlertRule: (id) =>
    set((state) => ({
      alertRules: state.alertRules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r
      ),
    })),

  deleteAlertRule: (id) =>
    set((state) => ({
      alertRules: state.alertRules.filter((r) => r.id !== id),
    })),

  addAlert: (alert) =>
    set((state) => {
      if (state.alerts.some((a) => a.id === alert.id)) return state
      return {
        alerts: [alert, ...state.alerts].slice(0, MAX_ALERTS),
        toastAlert: alert,
      }
    }),

  acknowledgeAlert: (id) =>
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, acknowledged: true } : a
      ),
      toastAlert: state.toastAlert?.id === id ? null : state.toastAlert,
    })),

  clearAlerts: () => set(() => ({ alerts: [], toastAlert: null })),

  dismissToast: () => set(() => ({ toastAlert: null })),

  setHosts: (hosts) => set(() => ({ hosts })),

  setSelectedHostId: (selectedHostId) => set(() => ({ selectedHostId })),

  setPacketStats: (packetStats) => set(() => ({ packetStats })),

  recordSnapshot: () => {
    const state = get()
    if (state.isReplayMode || state.nodes.length === 0) return
    const snapshot: HistorySnapshot = {
      id: `snap-${Date.now()}`,
      timestamp: new Date().toISOString(),
      nodes: state.nodes.map((n) => ({ ...n })),
      connections: state.connections.map((c) => ({ ...c })),
      threatEvents: state.threatEvents.map((t) => ({ ...t })),
    }
    set((s) => {
      const next = [...s.historySnapshots, snapshot]
      return {
        historySnapshots:
          next.length > MAX_LOCAL_SNAPSHOTS
            ? next.slice(next.length - MAX_LOCAL_SNAPSHOTS)
            : next,
      }
    })
  },

  setHistorySnapshots: (historySnapshots) =>
    set(() => ({
      historySnapshots,
      replayIndex: Math.max(0, historySnapshots.length - 1),
    })),

  enterReplayMode: () =>
    set((state) => {
      let snapshots = state.historySnapshots
      if (snapshots.length === 0 && state.nodes.length > 0) {
        snapshots = [
          {
            id: `snap-${Date.now()}`,
            timestamp: new Date().toISOString(),
            nodes: state.nodes.map((n) => ({ ...n })),
            connections: state.connections.map((c) => ({ ...c })),
            threatEvents: state.threatEvents.map((t) => ({ ...t })),
          },
        ]
      }
      return {
        isReplayMode: true,
        historySnapshots: snapshots,
        replayIndex: Math.max(0, snapshots.length - 1),
      }
    }),

  exitReplayMode: () => set(() => ({ isReplayMode: false })),

  setReplayIndex: (replayIndex) =>
    set((state) => ({
      replayIndex: Math.max(
        0,
        Math.min(replayIndex, Math.max(0, state.historySnapshots.length - 1))
      ),
    })),

  selectNode: (selectedNode) => set(() => ({ selectedNode })),

  setWsStatus: (wsStatus) => set(() => ({ wsStatus })),

  toggle3DMode: () => set((state) => ({ is3DMode: !state.is3DMode })),

  setActiveModal: (activeModal) => set(() => ({ activeModal })),

  filterByZone: (filteredZone) => set(() => ({ filteredZone })),

  toggleOwnerFilter: (owner) =>
    set((state) => ({
      selectedOwners: state.selectedOwners.includes(owner)
        ? state.selectedOwners.filter((o) => o !== owner)
        : [...state.selectedOwners, owner],
    })),

  toggleTypeFilter: (type) =>
    set((state) => ({
      selectedTypes: state.selectedTypes.includes(type)
        ? state.selectedTypes.filter((t) => t !== type)
        : [...state.selectedTypes, type],
    })),

  setSearchQuery: (searchQuery) => set(() => ({ searchQuery })),

  clearFilters: () =>
    set(() => ({
      filteredZone: null,
      selectedOwners: [],
      selectedTypes: [],
      searchQuery: '',
      selectedHostId: null,
    })),

  loadSampleData: () =>
    set((state) => {
      const sampleAlerts: AlertEvent[] = (sampleTopology.threatEvents || [])
        .filter((t) => t.severity === 'high' || t.severity === 'critical')
        .map((t) => ({
          id: `alert-${t.id}`,
          ruleId: 'rule-threat-high',
          ruleName: 'High / Critical Threat Detected',
          severity: t.severity,
          message: t.message,
          nodeId: t.nodeId,
          timestamp: t.timestamp,
          acknowledged: false,
        }))

      const snap: HistorySnapshot = {
        id: `snap-demo-${Date.now()}`,
        timestamp: new Date().toISOString(),
        nodes: sampleTopology.nodes,
        connections: sampleTopology.connections,
        threatEvents: sampleTopology.threatEvents || [],
      }

      return {
        isDemoMode: true,
        isReplayMode: false,
        topologyName: sampleTopology.name,
        nodes: sampleTopology.nodes,
        connections: sampleTopology.connections,
        securityZones: sampleTopology.securityZones,
        threatEvents: sampleTopology.threatEvents || [],
        alerts: sampleAlerts.length > 0 ? sampleAlerts : state.alerts,
        toastAlert: sampleAlerts[0] ?? null,
        historySnapshots: [...state.historySnapshots, snap].slice(-MAX_LOCAL_SNAPSHOTS),
        selectedNode: null,
        filteredZone: null,
        selectedOwners: [],
        selectedTypes: [],
        searchQuery: '',
        selectedHostId: null,
      }
    }),

  importTopology: (topology) =>
    set((state) => {
      const snap: HistorySnapshot = {
        id: `snap-import-${Date.now()}`,
        timestamp: new Date().toISOString(),
        nodes: topology.nodes,
        connections: topology.connections,
        threatEvents: topology.threatEvents || [],
      }
      return {
        isDemoMode: true,
        isReplayMode: false,
        topologyName: topology.name || 'Imported Topology',
        nodes: topology.nodes,
        connections: topology.connections,
        securityZones: topology.securityZones || [],
        threatEvents: topology.threatEvents || [],
        historySnapshots: [...state.historySnapshots, snap].slice(-MAX_LOCAL_SNAPSHOTS),
        selectedNode: null,
        filteredZone: null,
        selectedOwners: [],
        selectedTypes: [],
        searchQuery: '',
        selectedHostId: null,
      }
    }),

  exitDemoMode: () =>
    set(() => ({
      isDemoMode: false,
      isReplayMode: false,
      topologyName: 'Live Network Discovery',
      nodes: [],
      connections: [],
      securityZones: [],
      threatEvents: [],
      selectedNode: null,
      filteredZone: null,
      selectedOwners: [],
      selectedTypes: [],
      searchQuery: '',
      selectedHostId: null,
      wsStatus: 'connecting',
    })),

  clearNodes: () => set(() => ({ nodes: [], selectedNode: null })),

  clearAll: () =>
    set(() => ({
      nodes: [],
      connections: [],
      selectedNode: null,
      securityZones: [],
      threatEvents: [],
      filteredZone: null,
      selectedOwners: [],
      selectedTypes: [],
      searchQuery: '',
      selectedHostId: null,
    })),
}))
