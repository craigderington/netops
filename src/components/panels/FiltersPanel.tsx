import { useState } from 'react'
import { useNetOpsStore } from '@/lib/store'
import { useIsMobile } from '@/hooks/useMediaQuery'
import type { SecurityZoneType } from '@/lib/types'

const ZONE_OPTIONS: Array<{ value: SecurityZoneType; label: string; color: string }> = [
  { value: 'dmz', label: 'DMZ', color: '#ffb000' },
  { value: 'internal', label: 'INTERNAL', color: '#00ff41' },
  { value: 'public', label: 'PUBLIC', color: '#ff0055' },
  { value: 'private', label: 'PRIVATE', color: '#bd00ff' },
]

export function FiltersPanel() {
  const isMobile = useIsMobile()
  const [isOpen, setIsOpen] = useState(false)
  const {
    nodes,
    selectedOwners,
    selectedTypes,
    filteredZone,
    searchQuery,
    toggleOwnerFilter,
    toggleTypeFilter,
    filterByZone,
    setSearchQuery,
    clearFilters,
  } = useNetOpsStore()

  // Get unique owners, types, and zones
  const owners = [...new Set(nodes.map(n => n.owner).filter(Boolean))] as string[]
  const types = [...new Set(nodes.map(n => n.type))]
  const availableZones = new Set(nodes.map(n => n.securityZone).filter(Boolean))

  const activeFilterCount =
    selectedOwners.length +
    selectedTypes.length +
    (filteredZone ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0)

  return (
    <div style={{
      position: 'fixed',
      bottom: isMobile ? '12px' : '16px',
      left: isMobile ? '12px' : '16px',
      zIndex: 1000
    }}>
      {!isOpen ? (
        <button
          onClick={() => setIsOpen(true)}
          style={{
            background: 'rgba(10, 14, 20, 0.95)',
            backdropFilter: 'blur(8px)',
            border: activeFilterCount > 0 ? '1px solid #ffb000' : '1px solid rgba(0, 255, 65, 0.3)',
            borderRadius: '8px',
            padding: '12px 16px',
            color: activeFilterCount > 0 ? '#ffb000' : '#00ff41',
            fontFamily: 'monospace',
            fontSize: '13px',
            fontWeight: 'bold',
            cursor: 'pointer'
          }}
        >
          🔍 FILTERS ({activeFilterCount})
        </button>
      ) : (
        <div style={{
          background: 'rgba(10, 14, 20, 0.95)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(0, 255, 65, 0.3)',
          borderRadius: '8px',
          padding: '16px',
          width: isMobile ? 'calc(100vw - 24px)' : '300px',
          maxHeight: '65vh',
          overflowY: 'auto',
          fontFamily: 'monospace',
          fontSize: '12px',
          color: '#e6e6e6'
        }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '12px',
            paddingBottom: '8px',
            borderBottom: '1px solid rgba(0, 255, 65, 0.2)'
          }}>
            <span style={{ color: '#00ff41', fontWeight: 'bold' }}>FILTERS</span>
            <button
              onClick={() => setIsOpen(false)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#ff0055',
                cursor: 'pointer',
                fontSize: '16px'
              }}
            >
              ✕
            </button>
          </div>

          {/* Search input */}
          <div style={{ marginBottom: '16px' }}>
            <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '6px' }}>SEARCH</div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Hostname, IP, ASN, process..."
              style={{
                width: '100%',
                background: 'rgba(0, 0, 0, 0.45)',
                border: '1px solid rgba(0, 255, 65, 0.3)',
                borderRadius: '4px',
                padding: '6px 8px',
                color: '#e6e6e6',
                fontFamily: 'monospace',
                fontSize: '11px',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
          </div>

          {/* Security Zone Filter */}
          {availableZones.size > 0 && (
            <div style={{ marginBottom: '16px' }}>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '8px' }}>SECURITY ZONE</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {ZONE_OPTIONS.filter(z => availableZones.has(z.value)).map(zone => {
                  const active = filteredZone === zone.value
                  return (
                    <button
                      key={zone.value}
                      onClick={() => filterByZone(active ? null : zone.value)}
                      style={{
                        background: active ? `${zone.color}33` : 'transparent',
                        border: `1px solid ${active ? zone.color : 'rgba(255,255,255,0.2)'}`,
                        color: active ? zone.color : '#a0a0a0',
                        borderRadius: '4px',
                        padding: '4px 8px',
                        cursor: 'pointer',
                        fontFamily: 'monospace',
                        fontSize: '10px',
                        fontWeight: 'bold'
                      }}
                    >
                      {zone.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {owners.length > 0 && (
            <div style={{ marginBottom: '16px' }}>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '8px' }}>OWNER</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {owners.map(owner => (
                  <label key={owner} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={selectedOwners.includes(owner)}
                      onChange={() => toggleOwnerFilter(owner)}
                      style={{ cursor: 'pointer' }}
                    />
                    <span style={{ color: '#bd00ff', fontSize: '11px' }}>{owner}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {types.length > 0 && (
            <div>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '8px' }}>TYPE</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {types.map(type => (
                  <label key={type} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={selectedTypes.includes(type)}
                      onChange={() => toggleTypeFilter(type)}
                      style={{ cursor: 'pointer' }}
                    />
                    <span style={{ color: '#00d9ff', fontSize: '11px', textTransform: 'uppercase' }}>
                      {type.replace('-', ' ')}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {activeFilterCount > 0 && (
            <button
              onClick={clearFilters}
              style={{
                marginTop: '12px',
                width: '100%',
                background: 'transparent',
                border: '1px solid #ffb000',
                color: '#ffb000',
                borderRadius: '4px',
                padding: '8px',
                cursor: 'pointer',
                fontFamily: 'monospace',
                fontSize: '11px'
              }}
            >
              CLEAR ALL FILTERS
            </button>
          )}
        </div>
      )}
    </div>
  )
}
