import { useEffect, useRef } from 'react'
import { useNetOpsStore } from '@/lib/store'
import type { WSMessage } from '@/lib/types'

const WS_URL = import.meta.env.VITE_BACKEND_WS_URL || 'ws://localhost:8081/ws'

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const isDemoMode = useNetOpsStore((state) => state.isDemoMode)
  const setNodes = useNetOpsStore((state) => state.setNodes)
  const addNode = useNetOpsStore((state) => state.addNode)
  const updateNode = useNetOpsStore((state) => state.updateNode)
  const removeNode = useNetOpsStore((state) => state.removeNode)
  const setConnections = useNetOpsStore((state) => state.setConnections)
  const setWsStatus = useNetOpsStore((state) => state.setWsStatus)

  useEffect(() => {
    if (isDemoMode) {
      return
    }

    let isActive = true

    function connect() {
      if (!isActive) return
      setWsStatus('connecting')

      const ws = new WebSocket(WS_URL)

      ws.onopen = () => {
        if (!isActive) return
        setWsStatus('connected')
      }

      ws.onmessage = (event) => {
        if (!isActive) return
        try {
          const message: WSMessage = JSON.parse(event.data)

          switch (message.type) {
            case 'initial_state':
              setNodes(message.nodes ?? [])
              break

            case 'node_add':
              if (message.node) {
                addNode(message.node)
              }
              break

            case 'node_update':
              if (message.node) {
                updateNode(message.node.id, message.node)
              }
              break

            case 'node_remove':
              if (message.id) {
                removeNode(message.id)
              }
              break

            case 'connections_update':
              if (message.connections) {
                setConnections(message.connections)
              }
              break

            default:
              console.warn('Unknown message type:', message.type)
          }
        } catch (error) {
          console.error('Failed to parse WebSocket message:', error)
        }
      }

      ws.onerror = () => {
        if (!isActive) return
        setWsStatus('disconnected')
      }

      ws.onclose = () => {
        if (!isActive) return
        setWsStatus('disconnected')
        reconnectTimeoutRef.current = setTimeout(connect, 5000)
      }

      wsRef.current = ws
    }

    connect()

    return () => {
      isActive = false
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current)
      }
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
    }
  }, [isDemoMode, setNodes, addNode, updateNode, removeNode, setConnections, setWsStatus])
}
