import { useState, useMemo } from 'react'
import { useNetOpsStore } from '@/lib/store'
import { filterNodes } from '@/lib/filters'
import { useIsMobile } from '@/hooks/useMediaQuery'

export function StatusPanel() {
  const isMobile = useIsMobile()
  const {
    nodes,
    connections,
    threatEvents,
    wsStatus,
    isDemoMode,
    isReplayMode,
    hosts,
    packetStats,
    selectedOwners,
    selectedTypes,
    filteredZone,
    searchQuery,
    selectedHostId,
    loadSampleData,
    exitDemoMode,
  } = useNetOpsStore()
  const [isCollapsed, setIsCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  )

  const visibleNodes = useMemo(
    () =>
      filterNodes(nodes, {
        selectedOwners,
        selectedTypes,
        filteredZone,
        searchQuery,
        selectedHostId,
      }),
    [nodes, selectedOwners, selectedTypes, filteredZone, searchQuery, selectedHostId]
  )

  const onlineNodes = visibleNodes.filter(n => n.status === 'online').length
  const offlineNodes = visibleNodes.filter(n => n.status === 'offline').length
  const totalConnections = Math.max(
    connections.length,
    visibleNodes.reduce((sum, node) => sum + (node.connections || 0), 0)
  )
  const isFiltered = visibleNodes.length !== nodes.length

  const statusMeta = isReplayMode
    ? { label: 'REPLAY', color: '#bd00ff', pulse: false }
    : isDemoMode
      ? { label: 'DEMO MODE', color: '#ffb000', pulse: false }
      : wsStatus === 'connected'
        ? { label: 'CONNECTED', color: '#00ff41', pulse: true }
        : wsStatus === 'connecting'
          ? { label: 'CONNECTING...', color: '#ffb000', pulse: false }
          : { label: 'DISCONNECTED', color: '#ff0055', pulse: false }

  return (
    <div style={{
      position: 'fixed',
      top: isMobile ? '70px' : '16px',
      right: isMobile ? '12px' : '80px',
      zIndex: 1000,
      minWidth: isCollapsed ? 'auto' : (isMobile ? '220px' : '260px'),
      maxWidth: isMobile ? 'calc(100vw - 24px)' : undefined
    }}>
      <div style={{
        background: 'rgba(10, 14, 20, 0.95)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(0, 255, 65, 0.3)',
        borderRadius: '8px',
        padding: '12px 16px',
        fontFamily: 'monospace',
        fontSize: '14px',
        color: '#e6e6e6'
      }}>
        {isCollapsed ? (
          <button
            onClick={() => setIsCollapsed(false)}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: 0
            }}
          >
            <div style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              background: statusMeta.color,
              animation: statusMeta.pulse ? 'ping 2s infinite' : 'none'
            }} />
            <span style={{ color: '#00ff41', fontWeight: 'bold', fontSize: '13px' }}>
              {visibleNodes.length} nodes
            </span>
            <span style={{ color: '#a0a0a0', fontSize: '12px' }}>▼</span>
          </button>
        ) : (
          <>
            {/* Header */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '12px',
              paddingBottom: '8px',
              borderBottom: '1px solid rgba(0, 255, 65, 0.2)'
            }}>
              <span style={{ color: '#00ff41', fontWeight: 'bold' }}>
                {isDemoMode ? 'DEMO TOPOLOGY' : 'LIVE MONITORING'}
              </span>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}>
                <div style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: statusMeta.color,
                  animation: statusMeta.pulse ? 'ping 2s infinite' : 'none'
                }} />
                <span style={{
                  color: statusMeta.color,
                  fontSize: '11px'
                }}>
                  {statusMeta.label}
                </span>
                <button
                  onClick={() => setIsCollapsed(true)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#a0a0a0',
                    cursor: 'pointer',
                    fontSize: '14px',
                    padding: 0,
                    marginLeft: '4px'
                  }}
                >
                  ▲
                </button>
              </div>
            </div>

            {/* Stats */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#a0a0a0' }}>
                  {isFiltered ? 'Visible Nodes:' : 'Total Nodes:'}
                </span>
                <span style={{ color: '#00d9ff', fontWeight: 'bold' }}>
                  {isFiltered ? `${visibleNodes.length} / ${nodes.length}` : nodes.length}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#a0a0a0' }}>Online:</span>
                <span style={{ color: '#00ff41', fontWeight: 'bold' }}>{onlineNodes}</span>
              </div>
              {offlineNodes > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#a0a0a0' }}>Offline:</span>
                  <span style={{ color: '#666', fontWeight: 'bold' }}>{offlineNodes}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#a0a0a0' }}>Connections:</span>
                <span style={{ color: '#bd00ff', fontWeight: 'bold' }}>{totalConnections}</span>
              </div>
              {threatEvents.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#a0a0a0' }}>Active Threats:</span>
                  <span style={{ color: '#ff0055', fontWeight: 'bold' }}>{threatEvents.length}</span>
                </div>
              )}
              {hosts.length > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#a0a0a0' }}>Hosts Online:</span>
                  <span style={{ color: '#00d9ff', fontWeight: 'bold' }}>
                    {hosts.filter(h => h.status === 'online').length} / {hosts.length}
                  </span>
                </div>
              )}
              {packetStats && !isDemoMode && (
                <div style={{
                  marginTop: '4px',
                  paddingTop: '6px',
                  borderTop: '1px dashed rgba(0, 255, 65, 0.2)',
                  fontSize: '11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#a0a0a0' }}>Throughput:</span>
                    <span style={{ color: '#00ff41', fontWeight: 'bold' }}>
                      ↓{packetStats.rxMbps.toFixed(1)} ↑{packetStats.txMbps.toFixed(1)} Mbps
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#a0a0a0' }}>Capture Mode:</span>
                    <span style={{ color: '#ffb000' }}>{packetStats.captureMode}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Mode toggle */}
            <div style={{
              marginTop: '12px',
              paddingTop: '10px',
              borderTop: '1px solid rgba(0, 255, 65, 0.2)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <button
                onClick={isDemoMode ? exitDemoMode : loadSampleData}
                style={{
                  width: '100%',
                  background: isDemoMode ? 'rgba(0, 255, 65, 0.12)' : 'rgba(255, 176, 0, 0.12)',
                  border: `1px solid ${isDemoMode ? '#00ff41' : '#ffb000'}`,
                  color: isDemoMode ? '#00ff41' : '#ffb000',
                  borderRadius: '4px',
                  padding: '6px 10px',
                  cursor: 'pointer',
                  fontFamily: 'monospace',
                  fontSize: '11px',
                  fontWeight: 'bold'
                }}
              >
                {isDemoMode ? 'SWITCH TO LIVE MODE' : 'LOAD SAMPLE TOPOLOGY'}
              </button>
              <div style={{
                fontSize: '11px',
                color: '#a0a0a0',
                textAlign: 'center'
              }}>
                {isDemoMode
                  ? 'Showing sample zones, threats & metrics'
                  : wsStatus === 'connected'
                    ? 'Streaming live network telemetry'
                    : 'Waiting for backend on :8081...'}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
