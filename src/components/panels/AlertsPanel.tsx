import { useState, useEffect } from 'react'
import { Bell, Plus, Trash2, Check, X } from 'lucide-react'
import { useNetOpsStore } from '@/lib/store'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { api } from '@/lib/api'
import type { AlertRuleMetric, AlertSeverity } from '@/lib/types'

function getSeverityColor(severity: AlertSeverity): string {
  switch (severity) {
    case 'critical': return '#ff0055'
    case 'high': return '#ffb000'
    case 'medium': return '#00d9ff'
    case 'low': return '#00ff41'
  }
}

export function AlertsPanel() {
  const isMobile = useIsMobile()
  const {
    activeModal,
    setActiveModal,
    alertRules,
    alerts,
    toastAlert,
    setAlertRules,
    addAlertRule,
    toggleAlertRule,
    deleteAlertRule,
    acknowledgeAlert,
    clearAlerts,
    dismissToast,
  } = useNetOpsStore()

  const [tab, setTab] = useState<'alerts' | 'rules'>('alerts')
  const [name, setName] = useState('')
  const [metric, setMetric] = useState<AlertRuleMetric>('connections_gt')
  const [threshold, setThreshold] = useState('25')
  const [value, setValue] = useState('')
  const [severity, setSeverity] = useState<AlertSeverity>('high')
  const [browserNotifications, setBrowserNotifications] = useState(false)

  const isOpen = activeModal === 'alerts'

  // Sync rules from backend when modal opens (silently falls back to local rules when offline)
  useEffect(() => {
    if (!isOpen) return
    api.getAlertRules()
      .then((remoteRules) => {
        if (Array.isArray(remoteRules) && remoteRules.length > 0) {
          setAlertRules(remoteRules)
        }
      })
      .catch(() => {
        // Backend offline or demo mode; keep local rules
      })
  }, [isOpen, setAlertRules])

  // Auto-dismiss toast after 6s and optionally fire browser notification
  useEffect(() => {
    if (!toastAlert) return
    if (
      browserNotifications &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      new Notification(`NetOps Alert [${toastAlert.severity.toUpperCase()}]`, {
        body: toastAlert.message,
      })
    }
    const timer = setTimeout(dismissToast, 6000)
    return () => clearTimeout(timer)
  }, [toastAlert, browserNotifications, dismissToast])

  const handleEnableNotifications = async () => {
    if (typeof Notification === 'undefined') return
    if (Notification.permission === 'granted') {
      setBrowserNotifications((prev) => !prev)
      return
    }
    const perm = await Notification.requestPermission()
    setBrowserNotifications(perm === 'granted')
  }

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return

    const newRule = {
      id: `rule-${Date.now()}`,
      name: name.trim(),
      enabled: true,
      metric,
      threshold: metric === 'connections_gt' ? Number(threshold) || 10 : undefined,
      value: metric === 'port_match' || metric === 'threat_severity' ? value.trim() : undefined,
      severity,
    }

    try {
      const created = await api.createAlertRule(newRule)
      addAlertRule(created)
    } catch {
      addAlertRule(newRule)
    }

    setName('')
    setValue('')
  }

  const handleDeleteRule = async (id: string) => {
    deleteAlertRule(id)
    try {
      await api.deleteAlertRule(id)
    } catch {
      // Local delete already applied
    }
  }

  const handleAck = async (id: string) => {
    acknowledgeAlert(id)
    try {
      await api.acknowledgeAlert(id)
    } catch {
      // Local ack already applied
    }
  }

  return (
    <>
      {/* Toast Notification Banner */}
      {toastAlert && (
        <div
          style={{
            position: 'fixed',
            bottom: isMobile ? '74px' : '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 2100,
            maxWidth: 'calc(100vw - 32px)',
            width: '420px',
            background: 'rgba(10, 14, 20, 0.96)',
            border: `1px solid ${getSeverityColor(toastAlert.severity)}`,
            boxShadow: `0 0 18px ${getSeverityColor(toastAlert.severity)}44`,
            borderRadius: '8px',
            padding: '12px 14px',
            fontFamily: 'monospace',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
          }}
        >
          <Bell size={18} color={getSeverityColor(toastAlert.severity)} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{
              color: getSeverityColor(toastAlert.severity),
              fontWeight: 'bold',
              fontSize: '11px',
              textTransform: 'uppercase',
            }}>
              {toastAlert.ruleName} [{toastAlert.severity}]
            </div>
            <div style={{ color: '#e6e6e6', fontSize: '12px', marginTop: '2px' }}>
              {toastAlert.message}
            </div>
          </div>
          <button
            onClick={dismissToast}
            aria-label="Dismiss notification"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#a0a0a0',
              cursor: 'pointer',
              padding: '2px',
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Alerts Slide-out Drawer */}
      {isOpen && (
        <>
          <div
            onClick={() => setActiveModal('none')}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0, 0, 0, 0.5)',
              backdropFilter: 'blur(2px)',
              zIndex: 1998,
            }}
          />
          <div
            style={{
              position: 'fixed',
              top: 0,
              right: 0,
              width: isMobile ? '100vw' : '460px',
              maxWidth: '100vw',
              height: '100vh',
              background: 'rgba(10, 14, 20, 0.97)',
              borderLeft: '1px solid rgba(0, 255, 65, 0.35)',
              zIndex: 1999,
              display: 'flex',
              flexDirection: 'column',
              fontFamily: 'monospace',
              color: '#e6e6e6',
            }}
          >
            {/* Header */}
            <div style={{
              padding: '16px',
              borderBottom: '1px solid rgba(0, 255, 65, 0.25)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Bell size={18} color="#ffb000" />
                <span style={{ color: '#00ff41', fontWeight: 'bold', fontSize: '15px' }}>
                  ALERT CENTER
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  onClick={handleEnableNotifications}
                  style={{
                    background: browserNotifications ? 'rgba(0, 255, 65, 0.15)' : 'transparent',
                    border: `1px solid ${browserNotifications ? '#00ff41' : 'rgba(255,255,255,0.2)'}`,
                    color: browserNotifications ? '#00ff41' : '#a0a0a0',
                    borderRadius: '4px',
                    padding: '4px 8px',
                    cursor: 'pointer',
                    fontSize: '10px',
                    fontFamily: 'monospace',
                  }}
                >
                  {browserNotifications ? 'DESKTOP: ON' : 'DESKTOP: OFF'}
                </button>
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
            </div>

            {/* Tabs */}
            <div style={{
              display: 'flex',
              borderBottom: '1px solid rgba(0, 255, 65, 0.2)',
            }}>
              {(['alerts', 'rules'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  style={{
                    flex: 1,
                    padding: '10px',
                    background: tab === t ? 'rgba(0, 255, 65, 0.12)' : 'transparent',
                    border: 'none',
                    borderBottom: tab === t ? '2px solid #00ff41' : '2px solid transparent',
                    color: tab === t ? '#00ff41' : '#a0a0a0',
                    cursor: 'pointer',
                    fontFamily: 'monospace',
                    fontSize: '12px',
                    fontWeight: 'bold',
                    textTransform: 'uppercase',
                  }}
                >
                  {t === 'alerts' ? `EVENTS (${alerts.length})` : `RULES (${alertRules.length})`}
                </button>
              ))}
            </div>

            {/* Content */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
              {tab === 'alerts' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {alerts.length > 0 && (
                    <button
                      onClick={clearAlerts}
                      style={{
                        alignSelf: 'flex-end',
                        background: 'transparent',
                        border: '1px solid rgba(255, 176, 0, 0.4)',
                        color: '#ffb000',
                        borderRadius: '4px',
                        padding: '4px 10px',
                        cursor: 'pointer',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                    >
                      CLEAR ALL
                    </button>
                  )}

                  {alerts.length === 0 ? (
                    <div style={{ color: '#a0a0a0', fontSize: '12px', fontStyle: 'italic' }}>
                      No alerts triggered yet. Active rules are monitoring incoming topology events.
                    </div>
                  ) : (
                    alerts.map((alert) => {
                      const color = getSeverityColor(alert.severity)
                      return (
                        <div
                          key={alert.id}
                          style={{
                            background: alert.acknowledged
                              ? 'rgba(255, 255, 255, 0.03)'
                              : `${color}14`,
                            border: `1px solid ${alert.acknowledged ? 'rgba(255,255,255,0.12)' : color}`,
                            borderRadius: '6px',
                            padding: '10px',
                            opacity: alert.acknowledged ? 0.65 : 1,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <span style={{ color, fontWeight: 'bold', fontSize: '11px', textTransform: 'uppercase' }}>
                              [{alert.severity}] {alert.ruleName}
                            </span>
                            {!alert.acknowledged && (
                              <button
                                onClick={() => handleAck(alert.id)}
                                title="Acknowledge"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  background: 'rgba(0, 255, 65, 0.12)',
                                  border: '1px solid #00ff41',
                                  color: '#00ff41',
                                  borderRadius: '4px',
                                  padding: '2px 6px',
                                  cursor: 'pointer',
                                  fontSize: '10px',
                                  fontFamily: 'monospace',
                                }}
                              >
                                <Check size={12} /> ACK
                              </button>
                            )}
                          </div>
                          <div style={{ fontSize: '12px', marginTop: '6px' }}>{alert.message}</div>
                          <div style={{ fontSize: '10px', color: '#a0a0a0', marginTop: '6px' }}>
                            {new Date(alert.timestamp).toLocaleString()}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {/* New Rule Form */}
                  <form
                    onSubmit={handleAddRule}
                    style={{
                      background: 'rgba(0, 0, 0, 0.4)',
                      border: '1px solid rgba(0, 255, 65, 0.25)',
                      borderRadius: '6px',
                      padding: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ color: '#00ff41', fontSize: '11px', fontWeight: 'bold' }}>
                      CREATE CUSTOM RULE
                    </div>
                    <input
                      type="text"
                      placeholder="Rule name (e.g. RDP Port Watch)"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      style={{
                        background: 'rgba(10, 14, 20, 0.9)',
                        border: '1px solid rgba(0, 255, 65, 0.3)',
                        borderRadius: '4px',
                        padding: '6px 8px',
                        color: '#e6e6e6',
                        fontFamily: 'monospace',
                        fontSize: '12px',
                      }}
                    />
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <select
                        value={metric}
                        onChange={(e) => setMetric(e.target.value as AlertRuleMetric)}
                        style={{
                          flex: 1,
                          background: '#0a0e14',
                          border: '1px solid rgba(0, 255, 65, 0.3)',
                          borderRadius: '4px',
                          padding: '6px',
                          color: '#00d9ff',
                          fontFamily: 'monospace',
                          fontSize: '11px',
                        }}
                      >
                        <option value="connections_gt">Connections &gt; Threshold</option>
                        <option value="port_match">Remote Port Match</option>
                        <option value="threat_severity">Threat Severity &gt;=</option>
                        <option value="node_offline">Node Goes Offline</option>
                        <option value="new_node">New Node Discovered</option>
                      </select>
                      <select
                        value={severity}
                        onChange={(e) => setSeverity(e.target.value as AlertSeverity)}
                        style={{
                          background: '#0a0e14',
                          border: '1px solid rgba(0, 255, 65, 0.3)',
                          borderRadius: '4px',
                          padding: '6px',
                          color: '#ffb000',
                          fontFamily: 'monospace',
                          fontSize: '11px',
                        }}
                      >
                        <option value="low">LOW</option>
                        <option value="medium">MEDIUM</option>
                        <option value="high">HIGH</option>
                        <option value="critical">CRITICAL</option>
                      </select>
                    </div>

                    {metric === 'connections_gt' && (
                      <input
                        type="number"
                        min={1}
                        value={threshold}
                        onChange={(e) => setThreshold(e.target.value)}
                        placeholder="Threshold (e.g. 25)"
                        style={{
                          background: 'rgba(10, 14, 20, 0.9)',
                          border: '1px solid rgba(0, 255, 65, 0.3)',
                          borderRadius: '4px',
                          padding: '6px 8px',
                          color: '#e6e6e6',
                          fontFamily: 'monospace',
                          fontSize: '12px',
                        }}
                      />
                    )}
                    {(metric === 'port_match' || metric === 'threat_severity') && (
                      <input
                        type="text"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        placeholder={metric === 'port_match' ? 'Port number (e.g. 3389)' : 'high or critical'}
                        style={{
                          background: 'rgba(10, 14, 20, 0.9)',
                          border: '1px solid rgba(0, 255, 65, 0.3)',
                          borderRadius: '4px',
                          padding: '6px 8px',
                          color: '#e6e6e6',
                          fontFamily: 'monospace',
                          fontSize: '12px',
                        }}
                      />
                    )}

                    <button
                      type="submit"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        background: 'rgba(0, 255, 65, 0.16)',
                        border: '1px solid #00ff41',
                        color: '#00ff41',
                        borderRadius: '4px',
                        padding: '8px',
                        cursor: 'pointer',
                        fontFamily: 'monospace',
                        fontSize: '12px',
                        fontWeight: 'bold',
                      }}
                    >
                      <Plus size={14} /> ADD RULE
                    </button>
                  </form>

                  {/* Existing Rules */}
                  {alertRules.map((rule) => (
                    <div
                      key={rule.id}
                      style={{
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid rgba(0, 255, 65, 0.2)',
                        borderRadius: '6px',
                        padding: '10px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer', flex: 1 }}>
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => toggleAlertRule(rule.id)}
                          style={{ marginTop: '3px', cursor: 'pointer' }}
                        />
                        <div>
                          <div style={{ color: rule.enabled ? '#e6e6e6' : '#666', fontWeight: 'bold', fontSize: '12px' }}>
                            {rule.name}
                          </div>
                          <div style={{ color: '#a0a0a0', fontSize: '10px', marginTop: '2px' }}>
                            {rule.metric}
                            {rule.threshold !== undefined ? ` > ${rule.threshold}` : ''}
                            {rule.value ? ` = ${rule.value}` : ''} ·{' '}
                            <span style={{ color: getSeverityColor(rule.severity), textTransform: 'uppercase' }}>
                              {rule.severity}
                            </span>
                          </div>
                        </div>
                      </label>
                      <button
                        onClick={() => handleDeleteRule(rule.id)}
                        title="Delete rule"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#ff0055',
                          cursor: 'pointer',
                          padding: '4px',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
