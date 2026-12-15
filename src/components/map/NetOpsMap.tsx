import { useEffect, useMemo, useRef } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useNetOpsStore } from '@/lib/store'
import { filterNodes, escapeHtml } from '@/lib/filters'
import { useWebSocket } from '@/hooks/useWebSocket'
import { LegendPanel } from '@/components/panels/LegendPanel'
import { StatusPanel } from '@/components/panels/StatusPanel'
import { NodeDetailsPanel } from '@/components/panels/NodeDetailsPanel'
import { FiltersPanel } from '@/components/panels/FiltersPanel'
import { TerminalPanel } from '@/components/panels/TerminalPanel'
import { ToolbarPanel } from '@/components/panels/ToolbarPanel'
import { AlertsPanel } from '@/components/panels/AlertsPanel'
import { ImportModal } from '@/components/panels/ImportModal'
import { ReplayBar } from '@/components/panels/ReplayBar'
import type { NetworkNode, SecurityZoneType, ThreatEvent } from '@/lib/types'

const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
const CONNECTION_LAYER_IDS = ['connections-solid', 'connections-dashed', 'connections-dotted'] as const
const ZONE_LAYER_IDS = ['security-zones-fill', 'security-zones-outline'] as const
const PILLAR_LAYER_ID = 'nodes-3d-pillars'
const PILLAR_SOURCE_ID = 'nodes-3d-pillars-source'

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

function getStatusColor(status: NetworkNode['status']) {
  switch (status) {
    case 'online': return { border: '#00ff41', bg: 'rgba(0, 255, 65, 0.2)' }
    case 'warning': return { border: '#ffb000', bg: 'rgba(255, 176, 0, 0.2)' }
    case 'critical': return { border: '#ff0055', bg: 'rgba(255, 0, 85, 0.2)' }
    case 'offline': return { border: '#666', bg: 'rgba(102, 102, 102, 0.2)' }
    default: return { border: '#666', bg: 'rgba(102, 102, 102, 0.2)' }
  }
}

function getZoneStyle(type: SecurityZoneType) {
  switch (type) {
    case 'dmz': return { fill: 'rgba(255, 176, 0, 0.14)', outline: '#ffb000' }
    case 'internal': return { fill: 'rgba(0, 255, 65, 0.14)', outline: '#00ff41' }
    case 'public': return { fill: 'rgba(255, 0, 85, 0.14)', outline: '#ff0055' }
    case 'private': return { fill: 'rgba(189, 0, 255, 0.14)', outline: '#bd00ff' }
  }
}

function getThreatColor(severity: ThreatEvent['severity']): string {
  switch (severity) {
    case 'critical': return '#ff0055'
    case 'high': return '#ffb000'
    case 'medium': return '#ffb000'
    case 'low': return '#00d9ff'
  }
}

function getThreatIcon(type: ThreatEvent['type']): string {
  switch (type) {
    case 'failed-login': return '🔐'
    case 'port-scan': return '🔍'
    case 'ddos': return '💥'
    case 'intrusion': return '🚨'
  }
}

function buildOctagonPolygon(lng: number, lat: number, radiusDeg = 0.22): [number, number][] {
  const pts: [number, number][] = []
  const sides = 8
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * Math.PI * 2
    pts.push([
      lng + radiusDeg * Math.cos(angle),
      lat + radiusDeg * 0.75 * Math.sin(angle),
    ])
  }
  return pts
}

function computeNodePositions(nodes: NetworkNode[]) {
  const locationGroups = new Map<string, NetworkNode[]>()
  nodes.forEach(node => {
    const key = `${node.location.lat.toFixed(2)},${node.location.lng.toFixed(2)}`
    if (!locationGroups.has(key)) {
      locationGroups.set(key, [])
    }
    locationGroups.get(key)!.push(node)
  })

  const nodePositions = new Map<string, { lat: number; lng: number }>()
  locationGroups.forEach((group) => {
    if (group.length === 1) {
      nodePositions.set(group[0].id, group[0].location)
    } else {
      const baseLocation = group[0].location
      const radius = 0.3
      group.forEach((node, index) => {
        const angle = (index / group.length) * 2 * Math.PI
        nodePositions.set(node.id, {
          lat: baseLocation.lat + radius * Math.sin(angle),
          lng: baseLocation.lng + radius * Math.cos(angle)
        })
      })
    }
  })
  return nodePositions
}

export function NetOpsMap() {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef<maplibregl.Marker[]>([])
  const threatMarkers = useRef<maplibregl.Marker[]>([])

  const {
    nodes,
    connections,
    securityZones,
    threatEvents,
    is3DMode,
    isReplayMode,
    historySnapshots,
    replayIndex,
    selectedOwners,
    selectedTypes,
    filteredZone,
    searchQuery,
    selectedHostId,
    selectNode,
  } = useNetOpsStore()

  // Connect to WebSocket for live network discovery
  useWebSocket()

  // Use replay snapshot data when in replay mode
  const activeSnapshot = isReplayMode ? historySnapshots[replayIndex] : undefined
  const activeNodes = useMemo(
    () => activeSnapshot?.nodes ?? nodes,
    [activeSnapshot, nodes]
  )
  const activeConnections = useMemo(
    () => activeSnapshot?.connections ?? connections,
    [activeSnapshot, connections]
  )
  const activeThreats = useMemo(
    () => activeSnapshot?.threatEvents ?? threatEvents,
    [activeSnapshot, threatEvents]
  )

  const visibleNodes = useMemo(
    () =>
      filterNodes(activeNodes, {
        selectedOwners,
        selectedTypes,
        filteredZone,
        searchQuery,
        selectedHostId,
      }),
    [activeNodes, selectedOwners, selectedTypes, filteredZone, searchQuery, selectedHostId]
  )

  const nodePositions = useMemo(() => computeNodePositions(visibleNodes), [visibleNodes])

  // Initialize map
  useEffect(() => {
    if (!mapContainer.current || map.current) return

    map.current = new maplibregl.Map({
      container: mapContainer.current,
      style: MAP_STYLE,
      center: [-95.7129, 37.0902],
      zoom: 4,
      renderWorldCopies: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    })

    map.current.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')

    return () => {
      map.current?.remove()
      map.current = null
    }
  }, [])

  // Handle 3D camera pitch & extruded pillars
  useEffect(() => {
    if (!map.current) return
    let cancelled = false
    let timerId: ReturnType<typeof setTimeout> | undefined

    map.current.easeTo({
      pitch: is3DMode ? 58 : 0,
      bearing: is3DMode ? -20 : 0,
      duration: 800,
    })

    const updatePillars = () => {
      if (cancelled || !map.current) return
      if (!map.current.isStyleLoaded()) {
        timerId = setTimeout(updatePillars, 100)
        return
      }

      if (map.current.getLayer(PILLAR_LAYER_ID)) {
        map.current.removeLayer(PILLAR_LAYER_ID)
      }
      if (map.current.getSource(PILLAR_SOURCE_ID)) {
        map.current.removeSource(PILLAR_SOURCE_ID)
      }

      if (!is3DMode || visibleNodes.length === 0) return

      const features = visibleNodes.map(node => {
        const pos = nodePositions.get(node.id) || node.location
        const activity = (node.connections ?? node.metrics?.connections ?? 1)
        const cpuBoost = node.metrics?.cpu ? node.metrics.cpu * 1500 : 0
        const height = Math.min(450000, 45000 + activity * 14000 + cpuBoost)
        const colors = getStatusColor(node.status)
        return {
          type: 'Feature' as const,
          properties: {
            height,
            color: colors.border,
          },
          geometry: {
            type: 'Polygon' as const,
            coordinates: [buildOctagonPolygon(pos.lng, pos.lat)],
          },
        }
      })

      map.current.addSource(PILLAR_SOURCE_ID, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features,
        },
      })

      map.current.addLayer({
        id: PILLAR_LAYER_ID,
        type: 'fill-extrusion',
        source: PILLAR_SOURCE_ID,
        paint: {
          'fill-extrusion-color': ['get', 'color'],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.55,
        },
      })
    }

    updatePillars()

    return () => {
      cancelled = true
      if (timerId) clearTimeout(timerId)
    }
  }, [is3DMode, visibleNodes, nodePositions])

  // Render node markers
  useEffect(() => {
    markers.current.forEach(marker => marker.remove())
    markers.current = []

    if (!map.current || visibleNodes.length === 0) return

    visibleNodes.forEach(node => {
      const position = nodePositions.get(node.id) || node.location
      const isOffset = position.lat !== node.location.lat || position.lng !== node.location.lng
      const colors = getStatusColor(node.status)
      const isIPv6 = node.ipAddress.includes(':')
      const ipVersion = isIPv6 ? 'IPv6' : 'IPv4'
      const ipVersionColor = isIPv6 ? '#bd00ff' : '#00d9ff'
      const connCount = node.connections ?? node.metrics?.connections

      const el = document.createElement('div')
      el.innerHTML = `
        <div style="
          position: relative;
          width: 0;
          height: 0;
          cursor: pointer;
        ">
          <div style="
            position: absolute;
            width: 64px;
            height: 64px;
            top: 0;
            left: 0;
            transform: translate(-50%, -50%);
            border-radius: 50%;
            background: ${colors.border}33;
            border: 2px ${isOffset ? 'dashed' : 'solid'} ${colors.border}66;
            ${isOffset ? 'box-shadow: 0 0 0 2px rgba(255, 176, 0, 0.3);' : ''}
            z-index: 1;
          "></div>

          <div style="
            position: absolute;
            width: 44px;
            height: 44px;
            top: 0;
            left: 0;
            transform: translate(-50%, -50%);
            border-radius: 50%;
            border: 3px solid ${colors.border};
            background: ${colors.bg};
            display: flex;
            align-items: center;
            justify-content: center;
            backdrop-filter: blur(4px);
            z-index: 3;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
          ">
            <span style="font-size: 22px">${getDeviceIcon(node.type)}</span>
          </div>

          ${node.status === 'online' ? `
            <div style="
              position: absolute;
              width: 64px;
              height: 64px;
              top: 0;
              left: 0;
              border-radius: 50%;
              border: 3px solid ${colors.border};
              animation: netops-ping 2.5s cubic-bezier(0, 0, 0.2, 1) infinite;
              z-index: 2;
            "></div>
          ` : ''}
        </div>
        <div style="position: relative;">
          <div style="
            position: absolute;
            top: 32px;
            left: 0;
            transform: translateX(-50%);
            white-space: nowrap;
          ">
            <div style="
              background: rgba(10, 14, 20, 0.9);
              backdrop-filter: blur(4px);
              border: 1px solid rgba(0, 255, 65, 0.3);
              padding: 4px 8px;
              border-radius: 4px;
              font-family: monospace;
              font-size: 12px;
            ">
              <div style="color: #00ff41; font-weight: bold; font-size: 11px;">${escapeHtml(node.name)}</div>
              ${node.owner ? `<div style="color: #bd00ff; font-size: 9px; font-style: italic;">${escapeHtml(node.owner)}</div>` : ''}
              <div style="display: flex; align-items: center; gap: 4px; font-size: 10px;">
                <span style="color: ${ipVersionColor}; font-weight: bold; background: rgba(0,0,0,0.5); padding: 1px 4px; border-radius: 2px;">${ipVersion}</span>
                <span style="color: #00d9ff;">${escapeHtml(node.ipAddress)}</span>
              </div>
              ${connCount ? `<div style="color: #ffb000; font-size: 9px;">${connCount} connection${connCount > 1 ? 's' : ''}</div>` : ''}
            </div>
          </div>
        </div>
      `

      el.onclick = () => {
        selectNode(node)
      }
      el.style.cursor = 'pointer'

      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'center'
      })
        .setLngLat([position.lng, position.lat])
        .addTo(map.current!)

      markers.current.push(marker)
    })

    return () => {
      markers.current.forEach(marker => marker.remove())
      markers.current = []
    }
  }, [visibleNodes, nodePositions, selectNode])

  // Render threat event markers
  useEffect(() => {
    threatMarkers.current.forEach(marker => marker.remove())
    threatMarkers.current = []

    if (!map.current || activeThreats.length === 0 || visibleNodes.length === 0) return

    const visibleNodeMap = new Map(visibleNodes.map(n => [n.id, n]))

    activeThreats.forEach(threat => {
      const targetNode = visibleNodeMap.get(threat.nodeId)
      if (!targetNode) return

      const pos = nodePositions.get(targetNode.id) || targetNode.location
      const color = getThreatColor(threat.severity)

      const el = document.createElement('div')
      el.title = `${threat.type.toUpperCase()} (${threat.severity}): ${threat.message}`
      el.innerHTML = `
        <div style="
          width: 28px;
          height: 28px;
          border-radius: 50%;
          background: ${color}33;
          border: 2px solid ${color};
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 0 12px ${color};
          cursor: pointer;
          font-size: 14px;
        ">${getThreatIcon(threat.type)}</div>
      `
      el.onclick = (e) => {
        e.stopPropagation()
        selectNode(targetNode)
      }

      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'center',
        offset: [24, -24]
      })
        .setLngLat([pos.lng, pos.lat])
        .addTo(map.current!)

      threatMarkers.current.push(marker)
    })

    return () => {
      threatMarkers.current.forEach(marker => marker.remove())
      threatMarkers.current = []
    }
  }, [activeThreats, visibleNodes, nodePositions, selectNode])

  // Render connection lines styled by protocol
  useEffect(() => {
    if (!map.current) return
    let cancelled = false
    let timerId: ReturnType<typeof setTimeout> | undefined

    const updateConnections = () => {
      if (cancelled || !map.current) return
      if (!map.current.isStyleLoaded()) {
        timerId = setTimeout(updateConnections, 100)
        return
      }

      CONNECTION_LAYER_IDS.forEach(id => {
        if (map.current?.getLayer(id)) {
          map.current.removeLayer(id)
        }
      })
      if (map.current.getSource('connections')) {
        map.current.removeSource('connections')
      }

      if (activeConnections.length === 0 || visibleNodes.length === 0) return

      const visibleNodeMap = new Map(visibleNodes.map(n => [n.id, n]))
      const features = activeConnections
        .map(conn => {
          const fromNode = visibleNodeMap.get(conn.from)
          const toNode = visibleNodeMap.get(conn.to)
          if (!fromNode || !toNode) return null

          const fromPos = nodePositions.get(fromNode.id) || fromNode.location
          const toPos = nodePositions.get(toNode.id) || toNode.location

          return {
            type: 'Feature' as const,
            properties: {
              connType: conn.type,
              status: conn.status,
            },
            geometry: {
              type: 'LineString' as const,
              coordinates: [
                [fromPos.lng, fromPos.lat],
                [toPos.lng, toPos.lat]
              ]
            }
          }
        })
        .filter((f): f is NonNullable<typeof f> => f !== null)

      if (features.length === 0) return

      map.current.addSource('connections', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features
        }
      })

      map.current.addLayer({
        id: 'connections-solid',
        type: 'line',
        source: 'connections',
        filter: ['in', ['get', 'connType'], ['literal', ['https', 'http', 'vpn']]],
        paint: {
          'line-color': [
            'match',
            ['get', 'connType'],
            'http', '#00d9ff',
            'vpn', '#ffb000',
            '#00ff41'
          ],
          'line-width': [
            'match',
            ['get', 'connType'],
            'vpn', 4,
            'https', 2.5,
            2
          ],
          'line-opacity': 0.75
        }
      })

      map.current.addLayer({
        id: 'connections-dashed',
        type: 'line',
        source: 'connections',
        filter: ['==', ['get', 'connType'], 'ssh'],
        paint: {
          'line-color': '#00ff41',
          'line-width': 2,
          'line-dasharray': [4, 4],
          'line-opacity': 0.85
        }
      })

      map.current.addLayer({
        id: 'connections-dotted',
        type: 'line',
        source: 'connections',
        filter: ['==', ['get', 'connType'], 'database'],
        paint: {
          'line-color': '#bd00ff',
          'line-width': 2.5,
          'line-dasharray': [1.5, 2.5],
          'line-opacity': 0.85
        }
      })
    }

    updateConnections()

    return () => {
      cancelled = true
      if (timerId) clearTimeout(timerId)
    }
  }, [activeConnections, visibleNodes, nodePositions])

  // Render security zone polygons
  useEffect(() => {
    if (!map.current) return
    let cancelled = false
    let timerId: ReturnType<typeof setTimeout> | undefined

    const updateZones = () => {
      if (cancelled || !map.current) return
      if (!map.current.isStyleLoaded()) {
        timerId = setTimeout(updateZones, 100)
        return
      }

      ZONE_LAYER_IDS.forEach(id => {
        if (map.current?.getLayer(id)) {
          map.current.removeLayer(id)
        }
      })
      if (map.current.getSource('security-zones')) {
        map.current.removeSource('security-zones')
      }

      const activeZones = filteredZone
        ? securityZones.filter(z => z.type === filteredZone)
        : securityZones

      if (activeZones.length === 0) return

      const features = activeZones
        .filter(z => z.polygon.length >= 3)
        .map(zone => {
          const style = getZoneStyle(zone.type)
          return {
            type: 'Feature' as const,
            properties: {
              name: zone.name,
              fill: style.fill,
              outline: style.outline,
            },
            geometry: {
              type: 'Polygon' as const,
              coordinates: [[...zone.polygon, zone.polygon[0]]]
            }
          }
        })

      if (features.length === 0) return

      map.current.addSource('security-zones', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features
        }
      })

      map.current.addLayer({
        id: 'security-zones-fill',
        type: 'fill',
        source: 'security-zones',
        paint: {
          'fill-color': ['get', 'fill'],
          'fill-opacity': 1
        }
      })

      map.current.addLayer({
        id: 'security-zones-outline',
        type: 'line',
        source: 'security-zones',
        paint: {
          'line-color': ['get', 'outline'],
          'line-width': 2,
          'line-dasharray': [4, 2],
          'line-opacity': 0.8
        }
      })
    }

    updateZones()

    return () => {
      cancelled = true
      if (timerId) clearTimeout(timerId)
    }
  }, [securityZones, filteredZone])

  return (
    <>
      <style>{`
        @keyframes netops-ping {
          0% {
            transform: translate(-50%, -50%) scale(1);
            opacity: 0.75;
          }
          75%, 100% {
            transform: translate(-50%, -50%) scale(1.5);
            opacity: 0;
          }
        }
      `}</style>
      <div
        ref={mapContainer}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%'
        }}
      />
      <ToolbarPanel mapContainerRef={mapContainer} />
      <LegendPanel />
      <StatusPanel />
      <NodeDetailsPanel />
      <FiltersPanel />
      <TerminalPanel />
      <AlertsPanel />
      <ImportModal />
      <ReplayBar />
    </>
  )
}
