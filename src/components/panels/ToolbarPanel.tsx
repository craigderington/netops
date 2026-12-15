import { useState, useRef, useEffect } from 'react'
import {
  Download,
  Upload,
  Bell,
  Box,
  History,
  Server,
  ChevronDown,
} from 'lucide-react'
import { useNetOpsStore } from '@/lib/store'
import { useIsMobile } from '@/hooks/useMediaQuery'
import {
  buildExportSnapshot,
  exportMarkdownReport,
  exportPDFReport,
  exportTopologyJSON,
} from '@/lib/export'

interface ToolbarPanelProps {
  mapContainerRef: React.RefObject<HTMLDivElement | null>
}

export function ToolbarPanel({ mapContainerRef }: ToolbarPanelProps) {
  const isMobile = useIsMobile()
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const {
    nodes,
    connections,
    securityZones,
    threatEvents,
    topologyName,
    is3DMode,
    toggle3DMode,
    activeModal,
    setActiveModal,
    alerts,
    isReplayMode,
    enterReplayMode,
    exitReplayMode,
    hosts,
    selectedHostId,
    setSelectedHostId,
  } = useNetOpsStore()

  const unacknowledgedAlerts = alerts.filter((a) => !a.acknowledged).length

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const getSnapshot = () =>
    buildExportSnapshot(
      { nodes, connections, securityZones, threatEvents },
      topologyName
    )

  const handleExportJSON = () => {
    exportTopologyJSON(getSnapshot())
    setExportMenuOpen(false)
  }

  const handleExportMarkdown = () => {
    exportMarkdownReport(getSnapshot())
    setExportMenuOpen(false)
  }

  const handleExportPDF = async () => {
    setIsExportingPdf(true)
    try {
      await exportPDFReport(getSnapshot(), mapContainerRef.current)
    } finally {
      setIsExportingPdf(false)
      setExportMenuOpen(false)
    }
  }

  const buttonBase: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    background: 'rgba(10, 14, 20, 0.92)',
    border: '1px solid rgba(0, 255, 65, 0.3)',
    borderRadius: '6px',
    color: '#00ff41',
    fontFamily: 'monospace',
    fontSize: isMobile ? '11px' : '12px',
    fontWeight: 'bold',
    padding: isMobile ? '8px 10px' : '8px 12px',
    minHeight: isMobile ? '38px' : '34px',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  }

  return (
    <div
      className="netops-toolbar"
      style={{
        position: 'fixed',
        top: isMobile ? '12px' : '16px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        flexWrap: isMobile ? 'wrap' : 'nowrap',
        justifyContent: 'center',
        maxWidth: isMobile ? 'calc(100vw - 24px)' : 'calc(100vw - 540px)',
        padding: '4px 6px',
        background: 'rgba(10, 14, 20, 0.88)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(0, 255, 65, 0.25)',
        borderRadius: '10px',
      }}
    >
      {/* Host selector (multi-machine support) */}
      {hosts.length > 0 && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            background: 'rgba(0, 0, 0, 0.45)',
            border: '1px solid rgba(0, 217, 255, 0.4)',
            borderRadius: '6px',
            padding: '0 8px',
            minHeight: isMobile ? '38px' : '34px',
          }}
        >
          <Server size={14} color="#00d9ff" />
          <select
            aria-label="Filter by host"
            value={selectedHostId ?? ''}
            onChange={(e) => setSelectedHostId(e.target.value || null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#00d9ff',
              fontFamily: 'monospace',
              fontSize: '11px',
              fontWeight: 'bold',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="" style={{ background: '#0a0e14' }}>
              ALL HOSTS ({hosts.length})
            </option>
            {hosts.map((host) => (
              <option key={host.id} value={host.id} style={{ background: '#0a0e14' }}>
                {host.name} ({host.status})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 3D Mode Toggle */}
      <button
        onClick={toggle3DMode}
        title="Toggle 3D Extruded Visualization Mode"
        style={{
          ...buttonBase,
          borderColor: is3DMode ? '#00d9ff' : 'rgba(0, 255, 65, 0.3)',
          color: is3DMode ? '#00d9ff' : '#00ff41',
          background: is3DMode ? 'rgba(0, 217, 255, 0.16)' : buttonBase.background,
        }}
      >
        <Box size={14} />
        <span>{is3DMode ? '3D ON' : '3D'}</span>
      </button>

      {/* Replay Toggle */}
      <button
        onClick={isReplayMode ? exitReplayMode : enterReplayMode}
        title="Toggle Historical Timeline Replay"
        style={{
          ...buttonBase,
          borderColor: isReplayMode ? '#bd00ff' : 'rgba(0, 255, 65, 0.3)',
          color: isReplayMode ? '#bd00ff' : '#00ff41',
          background: isReplayMode ? 'rgba(189, 0, 255, 0.16)' : buttonBase.background,
        }}
      >
        <History size={14} />
        <span>{isMobile ? 'HIST' : 'REPLAY'}</span>
      </button>

      {/* Alerts Button */}
      <button
        onClick={() => setActiveModal(activeModal === 'alerts' ? 'none' : 'alerts')}
        title="Alert Rules & Notifications"
        style={{
          ...buttonBase,
          position: 'relative',
          borderColor:
            unacknowledgedAlerts > 0
              ? '#ff0055'
              : activeModal === 'alerts'
                ? '#ffb000'
                : 'rgba(0, 255, 65, 0.3)',
          color: unacknowledgedAlerts > 0 ? '#ff0055' : '#00ff41',
        }}
      >
        <Bell size={14} />
        {!isMobile && <span>ALERTS</span>}
        {unacknowledgedAlerts > 0 && (
          <span
            style={{
              background: '#ff0055',
              color: '#fff',
              borderRadius: '999px',
              padding: '1px 5px',
              fontSize: '10px',
              lineHeight: '14px',
            }}
          >
            {unacknowledgedAlerts}
          </span>
        )}
      </button>

      {/* Import Button (Terraform / Ansible / LazyTunnel / JSON) */}
      <button
        onClick={() => setActiveModal(activeModal === 'import' ? 'none' : 'import')}
        title="Import Terraform, Ansible, LazyTunnel, or JSON Topology"
        style={{
          ...buttonBase,
          borderColor: activeModal === 'import' ? '#ffb000' : 'rgba(0, 255, 65, 0.3)',
          color: activeModal === 'import' ? '#ffb000' : '#00ff41',
        }}
      >
        <Upload size={14} />
        <span>{isMobile ? 'IMP' : 'IMPORT'}</span>
      </button>

      {/* Export Dropdown */}
      <div ref={menuRef} style={{ position: 'relative' }}>
        <button
          onClick={() => setExportMenuOpen((prev) => !prev)}
          title="Export Topology Report (Markdown, PDF, JSON)"
          style={buttonBase}
        >
          <Download size={14} />
          <span>{isMobile ? 'EXP' : 'EXPORT'}</span>
          <ChevronDown size={12} />
        </button>

        {exportMenuOpen && (
          <div
            style={{
              position: 'absolute',
              top: 'calc(100% + 6px)',
              right: 0,
              minWidth: '185px',
              background: 'rgba(10, 14, 20, 0.98)',
              border: '1px solid rgba(0, 255, 65, 0.4)',
              borderRadius: '8px',
              padding: '6px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
              zIndex: 1300,
            }}
          >
            <button
              onClick={handleExportMarkdown}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#00ff41',
                textAlign: 'left',
                padding: '8px 10px',
                borderRadius: '4px',
                cursor: 'pointer',
                fontFamily: 'monospace',
                fontSize: '12px',
              }}
            >
              Markdown Report (.md)
            </button>
            <button
              onClick={handleExportPDF}
              disabled={isExportingPdf}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#00d9ff',
                textAlign: 'left',
                padding: '8px 10px',
                borderRadius: '4px',
                cursor: isExportingPdf ? 'wait' : 'pointer',
                fontFamily: 'monospace',
                fontSize: '12px',
                opacity: isExportingPdf ? 0.6 : 1,
              }}
            >
              {isExportingPdf ? 'Generating PDF...' : 'PDF Report (.pdf)'}
            </button>
            <button
              onClick={handleExportJSON}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#ffb000',
                textAlign: 'left',
                padding: '8px 10px',
                borderRadius: '4px',
                cursor: 'pointer',
                fontFamily: 'monospace',
                fontSize: '12px',
              }}
            >
              Topology Snapshot (.json)
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
