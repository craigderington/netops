import { useState, useEffect } from 'react'
import { useNetOpsStore } from '@/lib/store'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { api } from '@/lib/api'
import type { NetworkNode, ThreatIntelReport } from '@/lib/types'

function getDeviceIcon(type: NetworkNode['type']): string {
  switch (type) {
    case 'server': return '🖥️'
    case 'firewall': return '🛡️'
    case 'router': return '📡'
    case 'switch': return '🔀'
    case 'endpoint': return '💻'
    case 'load-balancer': return '⚖️'
    default: return '❓'
  }
}

function getStatusStyle(status: NetworkNode['status']) {
  switch (status) {
    case 'online':
      return { color: '#00ff41', bg: 'rgba(0, 255, 65, 0.2)' }
    case 'warning':
      return { color: '#ffb000', bg: 'rgba(255, 176, 0, 0.2)' }
    case 'critical':
      return { color: '#ff0055', bg: 'rgba(255, 0, 85, 0.2)' }
    default:
      return { color: '#666', bg: 'rgba(102, 102, 102, 0.2)' }
  }
}

function getZoneColor(zone: NonNullable<NetworkNode['securityZone']>) {
  switch (zone) {
    case 'dmz': return '#ffb000'
    case 'internal': return '#00ff41'
    case 'public': return '#ff0055'
    case 'private': return '#bd00ff'
  }
}

export function NodeDetailsPanel() {
  const isMobile = useIsMobile()
  const { selectedNode, threatEvents, selectNode, addThreatEvent } = useNetOpsStore()
  const [intelLoading, setIntelLoading] = useState(false)
  const [intelReport, setIntelReport] = useState<ThreatIntelReport | null>(null)
  const [intelError, setIntelError] = useState<string | null>(null)

  const selectedId = selectedNode?.id
  useEffect(() => {
    setIntelReport(null)
    setIntelError(null)
  }, [selectedId])

  if (!selectedNode) return null

  const isIPv6 = selectedNode.ipAddress.includes(':')
  const ipVersion = isIPv6 ? 'IPv6' : 'IPv4'
  const ipVersionColor = isIPv6 ? '#bd00ff' : '#00d9ff'
  const statusStyle = getStatusStyle(selectedNode.status)
  const nodeThreats = threatEvents.filter(t => t.nodeId === selectedNode.id)
  const activeConnections = selectedNode.connections ?? selectedNode.metrics?.connections

  const handleThreatIntelLookup = async () => {
    setIntelLoading(true)
    setIntelError(null)
    try {
      const report = await api.lookupThreatIntel(selectedNode.ipAddress)
      setIntelReport(report)
      if (report.score >= 25) {
        addThreatEvent({
          id: `ti-${selectedNode.ipAddress}-${Date.now()}`,
          type: 'intrusion',
          timestamp: report.checkedAt || new Date().toISOString(),
          nodeId: selectedNode.id,
          severity: report.severity,
          message: `Threat Intel score ${report.score}/100 (${report.sources.join(', ')})`,
        })
      }
    } catch (err) {
      setIntelError(err instanceof Error ? err.message : 'Threat intel lookup failed')
    } finally {
      setIntelLoading(false)
    }
  }

  return (
    <div style={{
      position: 'fixed',
      top: isMobile ? 'auto' : '50%',
      bottom: isMobile ? '12px' : 'auto',
      left: isMobile ? '12px' : 'auto',
      right: isMobile ? '12px' : '16px',
      transform: isMobile ? 'none' : 'translateY(-50%)',
      zIndex: 1200,
      width: isMobile ? 'auto' : '360px',
      maxHeight: isMobile ? '72vh' : '80vh',
      overflowY: 'auto'
    }}>
      <div style={{
        background: 'rgba(10, 14, 20, 0.95)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(0, 255, 65, 0.3)',
        borderRadius: '8px',
        padding: '16px',
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#e6e6e6'
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          marginBottom: '16px',
          paddingBottom: '12px',
          borderBottom: '1px solid rgba(0, 255, 65, 0.2)'
        }}>
          <div style={{ flex: 1 }}>
            <div style={{
              color: '#00ff41',
              fontWeight: 'bold',
              fontSize: '16px',
              marginBottom: '4px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <span style={{ fontSize: '24px' }}>{getDeviceIcon(selectedNode.type)}</span>
              <span>NODE DETAILS</span>
            </div>
          </div>
          <button
            onClick={() => selectNode(null)}
            style={{
              background: 'transparent',
              border: '1px solid #ff0055',
              color: '#ff0055',
              borderRadius: '4px',
              padding: '4px 8px',
              cursor: 'pointer',
              fontSize: '12px',
              fontFamily: 'monospace'
            }}
          >
            ✕ CLOSE
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>NAME</div>
            <div style={{ color: '#00ff41', fontWeight: 'bold' }}>{selectedNode.name}</div>
          </div>

          <div>
            <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>IP ADDRESS</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{
                color: ipVersionColor,
                fontWeight: 'bold',
                background: 'rgba(0,0,0,0.5)',
                padding: '2px 6px',
                borderRadius: '3px',
                fontSize: '11px'
              }}>
                {ipVersion}
              </span>
              <span style={{ color: '#00d9ff', fontFamily: 'monospace' }}>{selectedNode.ipAddress}</span>
            </div>
          </div>

          {selectedNode.owner && (
            <div>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>OWNER</div>
              <div style={{ color: '#bd00ff', fontStyle: 'italic' }}>{selectedNode.owner}</div>
            </div>
          )}

          {selectedNode.asn && (
            <div>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>ASN</div>
              <div style={{ color: '#ffb000' }}>{selectedNode.asn}</div>
            </div>
          )}

          <div>
            <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>TYPE</div>
            <div style={{
              color: '#00d9ff',
              textTransform: 'uppercase',
              fontSize: '12px',
              fontWeight: 'bold'
            }}>
              {selectedNode.type.replace('-', ' ')}
            </div>
          </div>

          <div>
            <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>STATUS</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div style={{
                display: 'inline-block',
                padding: '4px 8px',
                borderRadius: '4px',
                background: statusStyle.bg,
                border: `1px solid ${statusStyle.color}`,
                color: statusStyle.color,
                textTransform: 'uppercase',
                fontSize: '11px',
                fontWeight: 'bold'
              }}>
                {selectedNode.status}
              </div>
              {selectedNode.securityZone && (
                <div style={{
                  display: 'inline-block',
                  padding: '4px 8px',
                  borderRadius: '4px',
                  background: `${getZoneColor(selectedNode.securityZone)}22`,
                  border: `1px solid ${getZoneColor(selectedNode.securityZone)}`,
                  color: getZoneColor(selectedNode.securityZone),
                  textTransform: 'uppercase',
                  fontSize: '11px',
                  fontWeight: 'bold'
                }}>
                  ZONE: {selectedNode.securityZone}
                </div>
              )}
            </div>
          </div>

          {selectedNode.metrics && (
            <div style={{
              background: 'rgba(0, 0, 0, 0.35)',
              border: '1px solid rgba(0, 255, 65, 0.2)',
              borderRadius: '6px',
              padding: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <div style={{ color: '#00ff41', fontSize: '10px', fontWeight: 'bold' }}>RESOURCE METRICS</div>
              {[
                { label: 'CPU', value: selectedNode.metrics.cpu, color: selectedNode.metrics.cpu > 80 ? '#ff0055' : '#00ff41' },
                { label: 'MEMORY', value: selectedNode.metrics.memory, color: selectedNode.metrics.memory > 80 ? '#ffb000' : '#00d9ff' },
              ].map(metric => (
                <div key={metric.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '3px' }}>
                    <span style={{ color: '#a0a0a0' }}>{metric.label}</span>
                    <span style={{ color: metric.color, fontWeight: 'bold' }}>{metric.value}%</span>
                  </div>
                  <div style={{ height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{
                      width: `${Math.min(100, Math.max(0, metric.value))}%`,
                      height: '100%',
                      background: metric.color
                    }} />
                  </div>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', paddingTop: '4px' }}>
                <span style={{ color: '#a0a0a0' }}>BANDWIDTH</span>
                <span style={{ color: '#bd00ff', fontWeight: 'bold' }}>{selectedNode.metrics.bandwidth} Mbps</span>
              </div>
            </div>
          )}

          {nodeThreats.length > 0 && (
            <div style={{
              background: 'rgba(255, 0, 85, 0.12)',
              border: '1px solid rgba(255, 0, 85, 0.5)',
              borderRadius: '6px',
              padding: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}>
              <div style={{ color: '#ff0055', fontSize: '10px', fontWeight: 'bold' }}>
                THREAT ALERTS ({nodeThreats.length})
              </div>
              {nodeThreats.map(threat => (
                <div key={threat.id} style={{ fontSize: '11px', borderTop: '1px solid rgba(255, 0, 85, 0.2)', paddingTop: '6px' }}>
                  <div style={{ color: '#ffb000', fontWeight: 'bold', textTransform: 'uppercase' }}>
                    {threat.type.replace('-', ' ')} [{threat.severity}]
                  </div>
                  <div style={{ color: '#e6e6e6', marginTop: '2px' }}>{threat.message}</div>
                </div>
              ))}
            </div>
          )}

          {activeConnections !== undefined && activeConnections > 0 && (
            <div>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>ACTIVE CONNECTIONS</div>
              <div style={{
                color: '#ffb000',
                fontSize: '24px',
                fontWeight: 'bold'
              }}>
                {activeConnections}
              </div>
            </div>
          )}

          {selectedNode.process && (
            <div>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>PROCESS</div>
              <div style={{
                color: '#00d9ff',
                fontFamily: 'monospace',
                fontSize: '11px',
                background: 'rgba(0, 0, 0, 0.3)',
                padding: '6px 8px',
                borderRadius: '4px'
              }}>
                {selectedNode.process}
              </div>
            </div>
          )}

          <div>
            <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>COORDINATES</div>
            <div style={{ color: '#a0a0a0', fontSize: '11px' }}>
              {Math.abs(selectedNode.location.lat).toFixed(4)}°{selectedNode.location.lat < 0 ? 'S' : 'N'}, {Math.abs(selectedNode.location.lng).toFixed(4)}°{selectedNode.location.lng < 0 ? 'W' : 'E'}
            </div>
          </div>

          {/* Threat Intelligence Lookup (AbuseIPDB / VirusTotal) */}
          <div style={{
            background: 'rgba(0, 0, 0, 0.35)',
            border: '1px solid rgba(0, 217, 255, 0.25)',
            borderRadius: '6px',
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: '#00d9ff', fontSize: '10px', fontWeight: 'bold' }}>THREAT INTELLIGENCE</span>
              <button
                onClick={handleThreatIntelLookup}
                disabled={intelLoading}
                style={{
                  background: 'rgba(0, 217, 255, 0.14)',
                  border: '1px solid #00d9ff',
                  color: '#00d9ff',
                  borderRadius: '4px',
                  padding: '3px 8px',
                  cursor: intelLoading ? 'wait' : 'pointer',
                  fontFamily: 'monospace',
                  fontSize: '10px',
                  fontWeight: 'bold'
                }}
              >
                {intelLoading ? 'CHECKING...' : 'CHECK IP'}
              </button>
            </div>
            {intelError && (
              <div style={{ color: '#ffb000', fontSize: '11px' }}>{intelError}</div>
            )}
            {intelReport && (
              <div style={{ fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#a0a0a0' }}>Risk Score:</span>
                  <span style={{
                    color: intelReport.score >= 50 ? '#ff0055' : intelReport.score >= 25 ? '#ffb000' : '#00ff41',
                    fontWeight: 'bold'
                  }}>
                    {intelReport.score} / 100 ({intelReport.severity.toUpperCase()})
                  </span>
                </div>
                {intelReport.sources.length > 0 && (
                  <div style={{ color: '#a0a0a0' }}>
                    Sources: <span style={{ color: '#e6e6e6' }}>{intelReport.sources.join(', ')}</span>
                  </div>
                )}
                {intelReport.abuseConfidence !== undefined && (
                  <div style={{ color: '#a0a0a0' }}>
                    AbuseIPDB: <span style={{ color: '#ffb000' }}>{intelReport.abuseConfidence}% confidence ({intelReport.reportsCount} reports)</span>
                  </div>
                )}
                {intelReport.vtMalicious !== undefined && (
                  <div style={{ color: '#a0a0a0' }}>
                    VirusTotal: <span style={{ color: '#ff0055' }}>{intelReport.vtMalicious} malicious</span> / {intelReport.vtSuspicious ?? 0} suspicious
                  </div>
                )}
                {intelReport.note && (
                  <div style={{ color: '#a0a0a0', fontStyle: 'italic' }}>{intelReport.note}</div>
                )}
              </div>
            )}
          </div>

          {selectedNode.firstSeen && (
            <div>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>FIRST SEEN</div>
              <div style={{ color: '#a0a0a0', fontSize: '11px' }}>
                {new Date(selectedNode.firstSeen).toLocaleString()}
              </div>
            </div>
          )}
          {selectedNode.lastSeen && (
            <div>
              <div style={{ color: '#a0a0a0', fontSize: '10px', marginBottom: '4px' }}>LAST SEEN</div>
              <div style={{ color: '#a0a0a0', fontSize: '11px' }}>
                {new Date(selectedNode.lastSeen).toLocaleString()}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
