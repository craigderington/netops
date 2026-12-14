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
} from './types'
import { sampleTopology } from '@/data/sample-topology'

interface NetOpsStore {
  // State
  nodes: NetworkNode[]
  connections: Connection[]
  selectedNode: NetworkNode | null
  securityZones: SecurityZone[]
  threatEvents: ThreatEvent[]
  wsStatus: WSStatus
  isDemoMode: boolean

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
  setConnections: (connections: Array<{ from: string; to: string; type?: ConnectionType }>) => void

  // UI / connection state
  selectNode: (node: NetworkNode | null) => void
  setWsStatus: (status: WSStatus) => void
  filterByZone: (zone: SecurityZoneType | null) => void
  toggleOwnerFilter: (owner: string) => void
  toggleTypeFilter: (type: DeviceType) => void
  setSearchQuery: (query: string) => void
  clearFilters: () => void

  // Utility
  loadSampleData: () => void
  exitDemoMode: () => void
  clearNodes: () => void
  clearAll: () => void
}

export const useNetOpsStore = create<NetOpsStore>((set) => ({
  // Initial state
  nodes: [],
  connections: [],
  selectedNode: null,
  securityZones: [],
  threatEvents: [],
  wsStatus: 'connecting',
  isDemoMode: false,

  // Filters
  filteredZone: null,
  selectedOwners: [],
  selectedTypes: [],
  searchQuery: '',

  // Node operations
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

  // Connection operations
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
        latency: 0,
        bandwidth: 1000,
        status: 'active',
      })),
    })),

  // UI state
  selectNode: (node) =>
    set(() => ({
      selectedNode: node,
    })),

  setWsStatus: (wsStatus) =>
    set(() => ({
      wsStatus,
    })),

  filterByZone: (zone) =>
    set(() => ({
      filteredZone: zone,
    })),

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

  setSearchQuery: (searchQuery) =>
    set(() => ({
      searchQuery,
    })),

  clearFilters: () =>
    set(() => ({
      filteredZone: null,
      selectedOwners: [],
      selectedTypes: [],
      searchQuery: '',
    })),

  // Utility
  loadSampleData: () =>
    set(() => ({
      isDemoMode: true,
      nodes: sampleTopology.nodes,
      connections: sampleTopology.connections,
      securityZones: sampleTopology.securityZones,
      threatEvents: sampleTopology.threatEvents || [],
      selectedNode: null,
      filteredZone: null,
      selectedOwners: [],
      selectedTypes: [],
      searchQuery: '',
    })),

  exitDemoMode: () =>
    set(() => ({
      isDemoMode: false,
      nodes: [],
      connections: [],
      securityZones: [],
      threatEvents: [],
      selectedNode: null,
      filteredZone: null,
      selectedOwners: [],
      selectedTypes: [],
      searchQuery: '',
      wsStatus: 'connecting',
    })),

  clearNodes: () =>
    set(() => ({
      nodes: [],
      selectedNode: null,
    })),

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
    })),
}))
