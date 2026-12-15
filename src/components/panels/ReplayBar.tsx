import { useState, useEffect } from 'react'
import { Play, Pause, RotateCcw, X, RefreshCw } from 'lucide-react'
import { useNetOpsStore } from '@/lib/store'
import { useIsMobile } from '@/hooks/useMediaQuery'
import { api } from '@/lib/api'

export function ReplayBar() {
  const isMobile = useIsMobile()
  const {
    isReplayMode,
    historySnapshots,
    replayIndex,
    setReplayIndex,
    setHistorySnapshots,
    exitReplayMode,
  } = useNetOpsStore()

  const [isPlaying, setIsPlaying] = useState(false)
  const [speedMs, setSpeedMs] = useState(1200)
  const [loadingRemote, setLoadingRemote] = useState(false)

  // Fetch stored history from backend when entering replay mode
  useEffect(() => {
    if (!isReplayMode) return
    let active = true

    Promise.resolve()
      .then(() => {
        if (active) setLoadingRemote(true)
        return api.getHistory(150)
      })
      .then((snapshots) => {
        if (active && Array.isArray(snapshots) && snapshots.length > 0) {
          setHistorySnapshots(snapshots)
        }
      })
      .catch(() => {
        // Fallback to in-session recorded snapshots
      })
      .finally(() => {
        if (active) setLoadingRemote(false)
      })

    return () => {
      active = false
    }
  }, [isReplayMode, setHistorySnapshots])

  // Playback timer
  useEffect(() => {
    if (!isReplayMode || !isPlaying || historySnapshots.length <= 1) return

    const timer = setInterval(() => {
      const state = useNetOpsStore.getState()
      const next = state.replayIndex + 1
      if (next >= state.historySnapshots.length) {
        setIsPlaying(false)
      } else {
        setReplayIndex(next)
      }
    }, speedMs)

    return () => clearInterval(timer)
  }, [isReplayMode, isPlaying, speedMs, historySnapshots.length, setReplayIndex])

  if (!isReplayMode) return null

  const currentSnapshot = historySnapshots[replayIndex]

  return (
    <div
      style={{
        position: 'fixed',
        bottom: isMobile ? '70px' : '20px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 1300,
        width: isMobile ? 'calc(100vw - 24px)' : '640px',
        maxWidth: 'calc(100vw - 24px)',
        background: 'rgba(10, 14, 20, 0.96)',
        backdropFilter: 'blur(10px)',
        border: '1px solid #bd00ff',
        boxShadow: '0 0 20px rgba(189, 0, 255, 0.25)',
        borderRadius: '10px',
        padding: '12px 16px',
        fontFamily: 'monospace',
        color: '#e6e6e6',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: '#bd00ff', fontWeight: 'bold', fontSize: '12px' }}>
            TIMELINE REPLAY
          </span>
          <span style={{ color: '#00d9ff', fontSize: '11px' }}>
            {currentSnapshot
              ? new Date(currentSnapshot.timestamp).toLocaleString()
              : 'No snapshots recorded yet'}
          </span>
          {loadingRemote && <RefreshCw size={12} color="#ffb000" />}
        </div>
        <button
          onClick={() => {
            setIsPlaying(false)
            exitReplayMode()
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            background: 'rgba(255, 0, 85, 0.12)',
            border: '1px solid #ff0055',
            color: '#ff0055',
            borderRadius: '4px',
            padding: '4px 8px',
            cursor: 'pointer',
            fontFamily: 'monospace',
            fontSize: '11px',
          }}
        >
          <X size={12} /> EXIT
        </button>
      </div>

      {/* Timeline Slider */}
      <input
        type="range"
        min={0}
        max={Math.max(0, historySnapshots.length - 1)}
        value={replayIndex}
        disabled={historySnapshots.length <= 1}
        onChange={(e) => {
          setIsPlaying(false)
          setReplayIndex(Number(e.target.value))
        }}
        style={{
          width: '100%',
          accentColor: '#bd00ff',
          cursor: historySnapshots.length > 1 ? 'pointer' : 'not-allowed',
        }}
      />

      {/* Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            onClick={() => {
              if (replayIndex >= historySnapshots.length - 1) {
                setReplayIndex(0)
              }
              setIsPlaying((prev) => !prev)
            }}
            disabled={historySnapshots.length <= 1}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: 'rgba(0, 255, 65, 0.14)',
              border: '1px solid #00ff41',
              color: '#00ff41',
              borderRadius: '4px',
              padding: '4px 10px',
              cursor: historySnapshots.length > 1 ? 'pointer' : 'not-allowed',
              fontFamily: 'monospace',
              fontSize: '11px',
              fontWeight: 'bold',
            }}
          >
            {isPlaying ? <Pause size={12} /> : <Play size={12} />}
            {isPlaying ? 'PAUSE' : 'PLAY'}
          </button>

          <button
            onClick={() => {
              setIsPlaying(false)
              setReplayIndex(0)
            }}
            title="Restart"
            style={{
              background: 'transparent',
              border: '1px solid rgba(255,255,255,0.2)',
              color: '#e6e6e6',
              borderRadius: '4px',
              padding: '4px 8px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <RotateCcw size={12} />
          </button>

          <select
            value={speedMs}
            onChange={(e) => setSpeedMs(Number(e.target.value))}
            style={{
              background: '#0a0e14',
              border: '1px solid rgba(189, 0, 255, 0.4)',
              color: '#bd00ff',
              borderRadius: '4px',
              padding: '4px 6px',
              fontFamily: 'monospace',
              fontSize: '11px',
            }}
          >
            <option value={1500}>1x</option>
            <option value={750}>2x</option>
            <option value={350}>4x</option>
          </select>
        </div>

        <div style={{ fontSize: '11px', color: '#a0a0a0' }}>
          Frame <span style={{ color: '#00ff41', fontWeight: 'bold' }}>{historySnapshots.length ? replayIndex + 1 : 0}</span> / {historySnapshots.length}
          {currentSnapshot && (
            <> · {currentSnapshot.nodes.length} nodes · {currentSnapshot.connections.length} links</>
          )}
        </div>
      </div>
    </div>
  )
}
