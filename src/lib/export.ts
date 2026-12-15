import { jsPDF } from 'jspdf'
import html2canvas from 'html2canvas'
import type {
  NetworkNode,
  Connection,
  SecurityZone,
  ThreatEvent,
  NetworkTopology,
} from './types'

export interface ExportSnapshot {
  name: string
  exportedAt: string
  nodes: NetworkNode[]
  connections: Connection[]
  securityZones: SecurityZone[]
  threatEvents: ThreatEvent[]
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function formatTimestampForFilename(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-').slice(0, 19)
}

export function buildExportSnapshot(
  topology: Pick<NetworkTopology, 'nodes' | 'connections' | 'securityZones' | 'threatEvents'>,
  name = 'NetOps Topology Snapshot'
): ExportSnapshot {
  return {
    name,
    exportedAt: new Date().toISOString(),
    nodes: topology.nodes,
    connections: topology.connections,
    securityZones: topology.securityZones,
    threatEvents: topology.threatEvents ?? [],
  }
}

export function exportTopologyJSON(snapshot: ExportSnapshot) {
  const json = JSON.stringify(snapshot, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  triggerDownload(blob, `netops-topology-${formatTimestampForFilename()}.json`)
}

export function generateMarkdownReport(snapshot: ExportSnapshot): string {
  const onlineCount = snapshot.nodes.filter((n) => n.status === 'online').length
  const offlineCount = snapshot.nodes.filter((n) => n.status === 'offline').length
  const warningCount = snapshot.nodes.filter((n) => n.status === 'warning' || n.status === 'critical').length

  const lines: string[] = [
    `# ${snapshot.name}`,
    '',
    `**Exported:** ${snapshot.exportedAt}`,
    '',
    '## Summary',
    '',
    `- **Total Nodes:** ${snapshot.nodes.length} (${onlineCount} online, ${warningCount} warning/critical, ${offlineCount} offline)`,
    `- **Active Connections:** ${snapshot.connections.length}`,
    `- **Security Zones:** ${snapshot.securityZones.length}`,
    `- **Threat Alerts:** ${snapshot.threatEvents.length}`,
    '',
    '## Discovered Nodes',
    '',
    '| Name | IP Address | Type | Status | Owner / ASN | Zone | Connections | Process |',
    '|------|------------|------|--------|-------------|------|-------------|---------|',
  ]

  if (snapshot.nodes.length === 0) {
    lines.push('| _None_ | - | - | - | - | - | - | - |')
  } else {
    for (const node of snapshot.nodes) {
      const ownerAsn = [node.owner, node.asn].filter(Boolean).join(' ') || '-'
      const conns = node.connections ?? node.metrics?.connections ?? 0
      lines.push(
        `| ${node.name.replace(/\|/g, '\\|')} | \`${node.ipAddress}\` | ${node.type} | ${node.status} | ${ownerAsn.replace(/\|/g, '\\|')} | ${node.securityZone ?? '-'} | ${conns} | ${node.process ?? '-'} |`
      )
    }
  }

  lines.push('', '## Connections', '')
  lines.push('| From | To | Protocol | Latency (ms) | Bandwidth (Mbps) | Status |')
  lines.push('|------|----|----------|--------------|------------------|--------|')

  if (snapshot.connections.length === 0) {
    lines.push('| _None_ | - | - | - | - | - |')
  } else {
    const nodeNames = new Map(snapshot.nodes.map((n) => [n.id, n.name]))
    for (const conn of snapshot.connections) {
      const fromLabel = nodeNames.get(conn.from) ?? conn.from
      const toLabel = nodeNames.get(conn.to) ?? conn.to
      lines.push(
        `| ${fromLabel.replace(/\|/g, '\\|')} | ${toLabel.replace(/\|/g, '\\|')} | ${conn.type.toUpperCase()} | ${conn.latency} | ${conn.bandwidth} | ${conn.status} |`
      )
    }
  }

  if (snapshot.securityZones.length > 0) {
    lines.push('', '## Security Zones', '')
    for (const zone of snapshot.securityZones) {
      lines.push(`### ${zone.name} (${zone.type.toUpperCase()})`)
      if (zone.rules.length > 0) {
        for (const rule of zone.rules) {
          lines.push(`- ${rule}`)
        }
      } else {
        lines.push('- No rules defined')
      }
      lines.push('')
    }
  }

  if (snapshot.threatEvents.length > 0) {
    lines.push('', '## Threat Events', '')
    lines.push('| Severity | Type | Target Node | Timestamp | Details |')
    lines.push('|----------|------|-------------|-----------|---------|')
    const nodeNames = new Map(snapshot.nodes.map((n) => [n.id, n.name]))
    for (const threat of snapshot.threatEvents) {
      const target = nodeNames.get(threat.nodeId) ?? threat.nodeId
      lines.push(
        `| ${threat.severity.toUpperCase()} | ${threat.type} | ${target.replace(/\|/g, '\\|')} | ${threat.timestamp} | ${threat.message.replace(/\|/g, '\\|')} |`
      )
    }
  }

  lines.push('')
  return lines.join('\n')
}

export function exportMarkdownReport(snapshot: ExportSnapshot) {
  const md = generateMarkdownReport(snapshot)
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
  triggerDownload(blob, `netops-report-${formatTimestampForFilename()}.md`)
}

export async function exportPDFReport(
  snapshot: ExportSnapshot,
  mapElement?: HTMLElement | null
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 40
  let y = margin

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage()
      y = margin
    }
  }

  // Header
  doc.setFillColor(10, 14, 20)
  doc.rect(0, 0, pageWidth, 72, 'F')
  doc.setTextColor(0, 255, 65)
  doc.setFont('courier', 'bold')
  doc.setFontSize(18)
  doc.text('NETOPS VISUAL // TOPOLOGY REPORT', margin, 36)
  doc.setTextColor(160, 160, 160)
  doc.setFont('courier', 'normal')
  doc.setFontSize(9)
  doc.text(`Snapshot: ${snapshot.name} | Exported: ${snapshot.exportedAt}`, margin, 54)
  y = 92

  // Optional map screenshot
  if (mapElement) {
    try {
      const canvas = await html2canvas(mapElement, {
        useCORS: true,
        backgroundColor: '#0a0e14',
        logging: false,
        scale: 1,
      })
      const imgData = canvas.toDataURL('image/png')
      const imgWidth = pageWidth - margin * 2
      const imgHeight = Math.min(220, (canvas.height / canvas.width) * imgWidth)
      ensureSpace(imgHeight + 20)
      doc.addImage(imgData, 'PNG', margin, y, imgWidth, imgHeight)
      y += imgHeight + 18
    } catch {
      // Map tiles may block CORS canvas export; proceed with tabular report
    }
  }

  // Summary block
  doc.setTextColor(20, 20, 20)
  doc.setFont('courier', 'bold')
  doc.setFontSize(12)
  doc.text('Executive Summary', margin, y)
  y += 16

  doc.setFont('courier', 'normal')
  doc.setFontSize(10)
  const onlineCount = snapshot.nodes.filter((n) => n.status === 'online').length
  doc.text(
    `Nodes: ${snapshot.nodes.length} (${onlineCount} online)   Connections: ${snapshot.connections.length}   Zones: ${snapshot.securityZones.length}   Threats: ${snapshot.threatEvents.length}`,
    margin,
    y
  )
  y += 22

  // Nodes table
  doc.setFont('courier', 'bold')
  doc.setFontSize(12)
  doc.text('Network Nodes', margin, y)
  y += 16

  doc.setFontSize(8.5)
  doc.setTextColor(80, 80, 80)
  doc.text('NAME', margin, y)
  doc.text('IP ADDRESS', margin + 170, y)
  doc.text('TYPE', margin + 290, y)
  doc.text('STATUS', margin + 370, y)
  doc.text('CONNS', margin + 440, y)
  y += 6
  doc.setDrawColor(180, 180, 180)
  doc.line(margin, y, pageWidth - margin, y)
  y += 12

  doc.setFont('courier', 'normal')
  doc.setTextColor(30, 30, 30)
  for (const node of snapshot.nodes) {
    ensureSpace(16)
    const conns = node.connections ?? node.metrics?.connections ?? 0
    doc.text(node.name.slice(0, 28), margin, y)
    doc.text(node.ipAddress.slice(0, 20), margin + 170, y)
    doc.text(node.type.slice(0, 14), margin + 290, y)
    doc.text(node.status.toUpperCase(), margin + 370, y)
    doc.text(String(conns), margin + 440, y)
    y += 14
  }

  // Threat section
  if (snapshot.threatEvents.length > 0) {
    y += 12
    ensureSpace(36)
    doc.setFont('courier', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(180, 0, 50)
    doc.text('Threat Events', margin, y)
    y += 16

    doc.setFont('courier', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(30, 30, 30)
    for (const threat of snapshot.threatEvents) {
      ensureSpace(26)
      doc.text(`[${threat.severity.toUpperCase()}] ${threat.type} -> ${threat.nodeId}`, margin, y)
      y += 12
      const wrapped = doc.splitTextToSize(threat.message, pageWidth - margin * 2 - 12)
      doc.text(wrapped, margin + 12, y)
      y += wrapped.length * 11 + 6
    }
  }

  doc.save(`netops-report-${formatTimestampForFilename()}.pdf`)
}
