import type { DeviceType, NetworkNode, SecurityZoneType } from './types'

export interface NodeFilterCriteria {
  selectedOwners: string[]
  selectedTypes: DeviceType[]
  filteredZone: SecurityZoneType | null
  searchQuery: string
  selectedHostId?: string | null
}

export function filterNodes(
  nodes: NetworkNode[],
  criteria: NodeFilterCriteria
): NetworkNode[] {
  const query = criteria.searchQuery.trim().toLowerCase()

  return nodes.filter((node) => {
    if (criteria.selectedHostId) {
      const matchesHost =
        node.id === criteria.selectedHostId ||
        node.hostId === criteria.selectedHostId ||
        (node.hostIds?.includes(criteria.selectedHostId) ?? false)
      if (!matchesHost) {
        return false
      }
    }

    if (
      criteria.selectedOwners.length > 0 &&
      (!node.owner || !criteria.selectedOwners.includes(node.owner))
    ) {
      return false
    }

    if (
      criteria.selectedTypes.length > 0 &&
      !criteria.selectedTypes.includes(node.type)
    ) {
      return false
    }

    if (criteria.filteredZone && node.securityZone !== criteria.filteredZone) {
      return false
    }

    if (query) {
      const searchable = [
        node.name,
        node.ipAddress,
        node.owner,
        node.asn,
        node.process,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!searchable.includes(query)) {
        return false
      }
    }

    return true
  })
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
