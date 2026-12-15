import { useState } from 'react'
import { Upload, RefreshCw } from 'lucide-react'
import { useNetOpsStore } from '@/lib/store'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { api } from '@/lib/api'
import {
  buildLazyTunnelTopology,
  EXAMPLE_ANSIBLE,
  EXAMPLE_LAZYTUNNEL,
  EXAMPLE_TERRAFORM,
  parseAnsibleInventory,
  parseLazyTunnelConfig,
  parseNetOpsJSON,
  parseTerraformState,
} from '@/lib/importers'

type ImportFormat = 'terraform' | 'ansible' | 'lazytunnel' | 'json'

export function ImportModal() {
  const isMobile = useIsMobile()
  const { activeModal, setActiveModal, importTopology } = useNetOpsStore()
  const [format, setFormat] = useState<ImportFormat>('terraform')
  const [content, setContent] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [syncingTunnels, setSyncingTunnels] = useState(false)

  if (activeModal !== 'import') return null

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setContent(String(reader.result ?? ''))
      setError(null)
    }
    reader.readAsText(file)
  }

  const handleLoadExample = () => {
    setError(null)
    if (format === 'terraform') setContent(EXAMPLE_TERRAFORM)
    else if (format === 'ansible') setContent(EXAMPLE_ANSIBLE)
    else if (format === 'lazytunnel') setContent(EXAMPLE_LAZYTUNNEL)
    else {
      setContent(
        JSON.stringify(
          {
            name: 'Custom Topology',
            nodes: [
              {
                id: 'n1',
                name: 'Edge Router',
                type: 'router',
                ipAddress: '203.0.113.1',
                location: { lat: 40.7128, lng: -74.006 },
                status: 'online',
                securityZone: 'dmz',
              },
            ],
            connections: [],
            securityZones: [],
          },
          null,
          2
        )
      )
    }
  }

  const handleImport = () => {
    setError(null)
    try {
      let topology
      if (format === 'terraform') topology = parseTerraformState(content)
      else if (format === 'ansible') topology = parseAnsibleInventory(content)
      else if (format === 'lazytunnel') topology = parseLazyTunnelConfig(content)
      else topology = parseNetOpsJSON(content)

      if (topology.nodes.length === 0) {
        setError('No supported network nodes were found in the input.')
        return
      }

      importTopology(topology)
      setActiveModal('none')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse input')
    }
  }

  const handleSyncBackendLazyTunnel = async () => {
    setSyncingTunnels(true)
    setError(null)
    try {
      const tunnels = await api.getLazyTunnels()
      if (!tunnels.length) {
        setError('No tunnels found in backend LazyTunnel config (set LAZYTUNNEL_CONFIG).')
        return
      }
      importTopology(buildLazyTunnelTopology(tunnels))
      setActiveModal('none')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach backend /api/lazytunnel/tunnels')
    } finally {
      setSyncingTunnels(false)
    }
  }

  return (
    <>
      <div
        onClick={() => setActiveModal('none')}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.6)',
          backdropFilter: 'blur(3px)',
          zIndex: 1998,
        }}
      />
      <div
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: isMobile ? 'calc(100vw - 24px)' : '620px',
          maxHeight: '86vh',
          background: 'rgba(10, 14, 20, 0.98)',
          border: '1px solid rgba(0, 255, 65, 0.4)',
          borderRadius: '10px',
          zIndex: 1999,
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'monospace',
          color: '#e6e6e6',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{
          padding: '14px 16px',
          borderBottom: '1px solid rgba(0, 255, 65, 0.25)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Upload size={18} color="#ffb000" />
            <span style={{ color: '#00ff41', fontWeight: 'bold', fontSize: '15px' }}>
              IMPORT TOPOLOGY
            </span>
          </div>
          <button
            onClick={() => setActiveModal('none')}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#ff0055',
              cursor: 'pointer',
              fontSize: '18px',
            }}
          >
            ✕
          </button>
        </div>

        {/* Format tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid rgba(0, 255, 65, 0.2)', flexWrap: 'wrap' }}>
          {(
            [
              { id: 'terraform', label: 'Terraform' },
              { id: 'ansible', label: 'Ansible' },
              { id: 'lazytunnel', label: 'LazyTunnel' },
              { id: 'json', label: 'NetOps JSON' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setFormat(t.id)
                setError(null)
              }}
              style={{
                flex: 1,
                minWidth: '100px',
                padding: '10px 8px',
                background: format === t.id ? 'rgba(0, 255, 65, 0.14)' : 'transparent',
                border: 'none',
                borderBottom: format === t.id ? '2px solid #00ff41' : '2px solid transparent',
                color: format === t.id ? '#00ff41' : '#a0a0a0',
                cursor: 'pointer',
                fontFamily: 'monospace',
                fontSize: '11px',
                fontWeight: 'bold',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto' }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: 'rgba(0, 217, 255, 0.12)',
                border: '1px solid #00d9ff',
                color: '#00d9ff',
                borderRadius: '4px',
                padding: '6px 10px',
                cursor: 'pointer',
                fontSize: '11px',
                fontWeight: 'bold',
              }}
            >
              CHOOSE FILE
              <input type="file" onChange={handleFileUpload} style={{ display: 'none' }} />
            </label>

            <button
              onClick={handleLoadExample}
              style={{
                background: 'rgba(255, 176, 0, 0.12)',
                border: '1px solid #ffb000',
                color: '#ffb000',
                borderRadius: '4px',
                padding: '6px 10px',
                cursor: 'pointer',
                fontFamily: 'monospace',
                fontSize: '11px',
                fontWeight: 'bold',
              }}
            >
              LOAD EXAMPLE
            </button>

            {format === 'lazytunnel' && (
              <button
                onClick={handleSyncBackendLazyTunnel}
                disabled={syncingTunnels}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'rgba(0, 255, 65, 0.14)',
                  border: '1px solid #00ff41',
                  color: '#00ff41',
                  borderRadius: '4px',
                  padding: '6px 10px',
                  cursor: syncingTunnels ? 'wait' : 'pointer',
                  fontFamily: 'monospace',
                  fontSize: '11px',
                  fontWeight: 'bold',
                }}
              >
                <RefreshCw size={12} />
                {syncingTunnels ? 'SYNCING...' : 'SYNC LOCAL LAZYTUNNEL'}
              </button>
            )}
          </div>

          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              format === 'terraform'
                ? 'Paste terraform.tfstate JSON...'
                : format === 'ansible'
                  ? 'Paste Ansible INI or JSON inventory...'
                  : format === 'lazytunnel'
                    ? 'Paste LazyTunnel YAML or JSON config...'
                    : 'Paste exported NetOps topology JSON...'
            }
            rows={12}
            style={{
              width: '100%',
              background: 'rgba(0, 0, 0, 0.5)',
              border: '1px solid rgba(0, 255, 65, 0.3)',
              borderRadius: '6px',
              padding: '10px',
              color: '#00ff41',
              fontFamily: 'monospace',
              fontSize: '11px',
              resize: 'vertical',
              boxSizing: 'border-box',
            }}
          />

          {error && (
            <div style={{
              color: '#ff0055',
              background: 'rgba(255, 0, 85, 0.12)',
              border: '1px solid #ff0055',
              borderRadius: '4px',
              padding: '8px 10px',
              fontSize: '11px',
            }}>
              {error}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button
              onClick={() => setActiveModal('none')}
              style={{
                background: 'transparent',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                color: '#a0a0a0',
                borderRadius: '4px',
                padding: '8px 14px',
                cursor: 'pointer',
                fontFamily: 'monospace',
                fontSize: '12px',
              }}
            >
              CANCEL
            </button>
            <button
              onClick={handleImport}
              disabled={!content.trim()}
              style={{
                background: 'rgba(0, 255, 65, 0.18)',
                border: '1px solid #00ff41',
                color: '#00ff41',
                borderRadius: '4px',
                padding: '8px 16px',
                cursor: content.trim() ? 'pointer' : 'not-allowed',
                opacity: content.trim() ? 1 : 0.5,
                fontFamily: 'monospace',
                fontSize: '12px',
                fontWeight: 'bold',
              }}
            >
              IMPORT TO MAP
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
