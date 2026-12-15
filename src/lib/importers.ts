import type {
  Connection,
  DeviceType,
  LazyTunnelInfo,
  Location,
  NetworkNode,
  NetworkTopology,
  SecurityZoneType,
} from './types'

const CLOUD_REGIONS: Record<string, Location> = {
  'us-east-1': { lat: 39.0438, lng: -77.4874 },
  'us-east-2': { lat: 39.9612, lng: -82.9988 },
  'us-west-1': { lat: 37.3382, lng: -121.8863 },
  'us-west-2': { lat: 45.8401, lng: -119.7006 },
  'eu-west-1': { lat: 53.3498, lng: -6.2603 },
  'eu-central-1': { lat: 50.1109, lng: 8.6821 },
  'ap-southeast-1': { lat: 1.3521, lng: 103.8198 },
  'ap-northeast-1': { lat: 35.6762, lng: 139.6503 },
  'us-central1': { lat: 41.2619, lng: -95.8608 },
  'europe-west1': { lat: 50.4501, lng: 3.8196 },
  'eastus': { lat: 37.3719, lng: -79.8164 },
  'westus2': { lat: 47.6062, lng: -122.3321 },
  'nyc1': { lat: 40.7128, lng: -74.006 },
  'sfo3': { lat: 37.7749, lng: -122.4194 },
  'fra1': { lat: 50.1109, lng: 8.6821 },
}

function regionToLocation(region?: string, index = 0): Location {
  if (region) {
    const normalized = region.trim().toLowerCase()
    for (const [key, loc] of Object.entries(CLOUD_REGIONS)) {
      if (normalized.startsWith(key)) {
        return { ...loc }
      }
    }
  }
  const fallbackRegions = Object.values(CLOUD_REGIONS)
  return { ...fallbackRegions[index % fallbackRegions.length] }
}

function inferDeviceTypeFromString(raw: string): DeviceType {
  const s = raw.toLowerCase()
  if (s.includes('lb') || s.includes('alb') || s.includes('elb') || s.includes('load') || s.includes('haproxy') || s.includes('nginx')) {
    return 'load-balancer'
  }
  if (s.includes('firewall') || s.includes('waf') || s.includes('security_group') || s.includes('bastion') || s.includes('pfsense')) {
    return 'firewall'
  }
  if (s.includes('router') || s.includes('gateway') || s.includes('nat') || s.includes('igw') || s.includes('vpn')) {
    return 'router'
  }
  if (s.includes('switch') || s.includes('vpc') || s.includes('subnet')) {
    return 'switch'
  }
  if (s.includes('workstation') || s.includes('client') || s.includes('laptop') || s.includes('endpoint')) {
    return 'endpoint'
  }
  return 'server'
}

interface TerraformInstance {
  attributes?: Record<string, unknown>
}

interface TerraformResource {
  type?: string
  name?: string
  provider?: string
  instances?: TerraformInstance[]
}

interface TerraformState {
  resources?: TerraformResource[]
}

/**
 * Parses a Terraform state file (terraform.tfstate JSON) into a NetOps NetworkTopology.
 */
export function parseTerraformState(rawJson: string): NetworkTopology {
  const state = JSON.parse(rawJson) as TerraformState
  const resources = state.resources ?? []

  const nodes: NetworkNode[] = []
  const connections: Connection[] = []

  const lbIds: string[] = []
  const appIds: string[] = []
  const dbIds: string[] = []
  const gwIds: string[] = []

  resources.forEach((res, resIdx) => {
    const resType = res.type ?? ''
    const resName = res.name ?? `resource-${resIdx}`
    const instances = res.instances ?? []

    // Focus on network-visible infrastructure resources
    const supported =
      resType.includes('instance') ||
      resType.includes('virtual_machine') ||
      resType.includes('droplet') ||
      resType.includes('lb') ||
      resType.includes('db') ||
      resType.includes('rds') ||
      resType.includes('sql') ||
      resType.includes('nat_gateway') ||
      resType.includes('internet_gateway') ||
      resType.includes('firewall') ||
      resType.includes('vpn')

    if (!supported) return

    instances.forEach((inst, instIdx) => {
      const attrs = inst.attributes ?? {}
      const tags = (attrs.tags as Record<string, string> | undefined) ?? {}
      const id = String(attrs.id ?? `${resType}-${resName}-${instIdx}`)
      const name =
        tags.Name ||
        String(attrs.name ?? attrs.identifier ?? `${resName}${instances.length > 1 ? `-${instIdx}` : ''}`)
      const ipAddress = String(
        attrs.public_ip ||
          attrs.private_ip ||
          attrs.ipv4_address ||
          attrs.endpoint ||
          attrs.dns_name ||
          `10.0.${resIdx % 250}.${instIdx + 10}`
      )
      const az = String(attrs.availability_zone ?? attrs.zone ?? attrs.location ?? attrs.region ?? 'us-east-1')
      const region = az.replace(/[a-z]$/, '')
      const deviceType = inferDeviceTypeFromString(`${resType} ${name}`)
      const isPublic = Boolean(attrs.public_ip || attrs.ipv4_address || resType.includes('lb') || resType.includes('internet_gateway'))
      const securityZone: SecurityZoneType = resType.includes('db') || resType.includes('rds')
        ? 'private'
        : isPublic
          ? 'public'
          : 'internal'

      const owner = resType.startsWith('aws_')
        ? 'Amazon AWS (Terraform)'
        : resType.startsWith('google_')
          ? 'Google Cloud (Terraform)'
          : resType.startsWith('azurerm_')
            ? 'Microsoft Azure (Terraform)'
            : resType.startsWith('digitalocean_')
              ? 'DigitalOcean (Terraform)'
              : 'Terraform Managed'

      nodes.push({
        id,
        name,
        type: deviceType,
        ipAddress,
        location: regionToLocation(region, nodes.length),
        securityZone,
        status: 'online',
        owner,
        metadata: {
          terraformType: resType,
          region: az,
        },
      })

      if (deviceType === 'load-balancer') lbIds.push(id)
      else if (resType.includes('db') || resType.includes('rds') || resType.includes('sql')) dbIds.push(id)
      else if (deviceType === 'router' || deviceType === 'firewall') gwIds.push(id)
      else appIds.push(id)
    })
  })

  // Infer logical architecture connections: gateways -> LBs -> app servers -> databases
  for (const gw of gwIds) {
    for (const lb of lbIds) {
      connections.push({
        id: `tf-${gw}-${lb}`,
        from: gw,
        to: lb,
        type: 'https',
        latency: 4,
        bandwidth: 1000,
        status: 'active',
      })
    }
  }
  for (const lb of lbIds) {
    for (const app of appIds) {
      connections.push({
        id: `tf-${lb}-${app}`,
        from: lb,
        to: app,
        type: 'http',
        latency: 2,
        bandwidth: 1000,
        status: 'active',
      })
    }
  }
  for (const app of appIds) {
    for (const db of dbIds) {
      connections.push({
        id: `tf-${app}-${db}`,
        from: app,
        to: db,
        type: 'database',
        latency: 1,
        bandwidth: 500,
        status: 'active',
      })
    }
  }

  return {
    name: 'Terraform State Topology',
    nodes,
    connections,
    securityZones: [],
    threatEvents: [],
  }
}

/**
 * Parses an Ansible inventory (INI or JSON format) into a NetOps NetworkTopology.
 */
export function parseAnsibleInventory(raw: string): NetworkTopology {
  const trimmed = raw.trim()
  const nodes: NetworkNode[] = []
  const connections: Connection[] = []
  const seenIds = new Set<string>()
  const groupMembers = new Map<string, string[]>()

  const addHost = (
    hostName: string,
    group: string,
    vars: Record<string, string>
  ) => {
    const id = `ansible-${hostName}`
    if (!groupMembers.has(group)) groupMembers.set(group, [])
    groupMembers.get(group)!.push(id)
    if (seenIds.has(id)) return
    seenIds.add(id)

    const ip = vars.ansible_host || vars.ip || hostName
    const lat = vars.lat ? Number(vars.lat) : undefined
    const lng = vars.lng ? Number(vars.lng) : undefined
    const location =
      lat !== undefined && lng !== undefined && !Number.isNaN(lat) && !Number.isNaN(lng)
        ? { lat, lng }
        : regionToLocation(vars.region, nodes.length)

    const type = inferDeviceTypeFromString(`${group} ${hostName}`)
    const zone: SecurityZoneType =
      group.toLowerCase().includes('dmz') || type === 'load-balancer'
        ? 'dmz'
        : group.toLowerCase().includes('db') || group.toLowerCase().includes('database')
          ? 'private'
          : 'internal'

    nodes.push({
      id,
      name: hostName,
      type,
      ipAddress: ip,
      location,
      securityZone: zone,
      status: 'online',
      owner: `Ansible [${group}]`,
      metadata: {
        group,
        ansibleUser: vars.ansible_user,
        ansiblePort: vars.ansible_port,
      },
    })
  }

  if (trimmed.startsWith('{')) {
    // Ansible JSON inventory
    const parsed = JSON.parse(trimmed) as Record<
      string,
      { hosts?: string[] | Record<string, Record<string, unknown>> }
    >
    const hostvars =
      ((parsed._meta as unknown as { hostvars?: Record<string, Record<string, unknown>> })
        ?.hostvars) ?? {}

    for (const [group, data] of Object.entries(parsed)) {
      if (group === '_meta' || !data || !data.hosts) continue
      if (Array.isArray(data.hosts)) {
        for (const h of data.hosts) {
          const hv = hostvars[h] ?? {}
          const vars: Record<string, string> = {}
          for (const [k, v] of Object.entries(hv)) vars[k] = String(v)
          addHost(h, group, vars)
        }
      } else {
        for (const [h, hv] of Object.entries(data.hosts)) {
          const vars: Record<string, string> = {}
          for (const [k, v] of Object.entries(hv ?? {})) vars[k] = String(v)
          addHost(h, group, vars)
        }
      }
    }
  } else {
    // Ansible INI inventory
    let currentGroup = 'ungrouped'
    const lines = trimmed.split(/\r?\n/)

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#') || line.startsWith(';')) continue

      const sectionMatch = line.match(/^\[([^\]]+)\]$/)
      if (sectionMatch) {
        currentGroup = sectionMatch[1].split(':')[0]
        continue
      }

      if (line.includes(':vars') || line.includes(':children')) continue

      const parts = line.split(/\s+/)
      const hostName = parts[0]
      if (!hostName || hostName.includes('=')) continue

      const vars: Record<string, string> = {}
      for (let i = 1; i < parts.length; i++) {
        const eqIdx = parts[i].indexOf('=')
        if (eqIdx > 0) {
          vars[parts[i].slice(0, eqIdx)] = parts[i].slice(eqIdx + 1).replace(/^["']|["']$/g, '')
        }
      }

      addHost(hostName, currentGroup, vars)
    }
  }

  // Create SSH management links from control node if multiple hosts exist
  if (nodes.length > 0) {
    const controlId = 'ansible-control'
    nodes.unshift({
      id: controlId,
      name: 'Ansible Control Node',
      type: 'endpoint',
      ipAddress: '127.0.0.1',
      location: { lat: 39.8283, lng: -98.5795 },
      securityZone: 'internal',
      status: 'online',
      owner: 'Ansible Controller',
    })

    for (const node of nodes.slice(1)) {
      connections.push({
        id: `ans-ssh-${node.id}`,
        from: controlId,
        to: node.id,
        type: 'ssh',
        latency: 12,
        bandwidth: 100,
        status: 'active',
      })
    }
  }

  return {
    name: 'Ansible Inventory Topology',
    nodes,
    connections,
    securityZones: [],
    threatEvents: [],
  }
}

/**
 * Converts LazyTunnel tunnel definitions (from backend API or pasted YAML/JSON config)
 * into a NetOps topology with green dashed SSH tunnel connections.
 */
export function buildLazyTunnelTopology(tunnels: LazyTunnelInfo[]): NetworkTopology {
  const localId = 'lazytunnel-local'
  const nodes: NetworkNode[] = [
    {
      id: localId,
      name: 'LazyTunnel Local Client',
      type: 'endpoint',
      ipAddress: '127.0.0.1',
      location: { lat: 37.7749, lng: -122.4194 },
      securityZone: 'internal',
      status: 'online',
      owner: 'LazyTunnel SSH Manager',
      connections: tunnels.length,
    },
  ]

  const connections: Connection[] = []

  tunnels.forEach((tunnel, idx) => {
    const bastionId = `lt-ssh-${tunnel.name}-${idx}`
    const targetId = `lt-dst-${tunnel.name}-${idx}`
    const bastionLoc = regionToLocation(undefined, idx)
    const targetLoc = {
      lat: bastionLoc.lat + 1.8,
      lng: bastionLoc.lng + 2.4,
    }

    nodes.push({
      id: bastionId,
      name: `${tunnel.name} (SSH ${tunnel.sshHost}:${tunnel.sshPort})`,
      type: 'firewall',
      ipAddress: tunnel.sshHost,
      location: bastionLoc,
      securityZone: 'dmz',
      status: tunnel.status,
      owner: 'LazyTunnel Bastion',
      process: `ssh -L ${tunnel.localPort}:${tunnel.remoteHost}:${tunnel.remotePort}`,
      connections: 1,
    })

    connections.push({
      id: `lt-conn-ssh-${idx}`,
      from: localId,
      to: bastionId,
      type: 'ssh',
      latency: tunnel.latencyMs,
      bandwidth: 250,
      status: tunnel.status === 'online' ? 'active' : 'inactive',
    })

    if (tunnel.remoteHost && tunnel.remoteHost !== 'localhost' && tunnel.remoteHost !== '127.0.0.1') {
      nodes.push({
        id: targetId,
        name: `${tunnel.remoteHost}:${tunnel.remotePort}`,
        type: inferDeviceTypeFromString(tunnel.remoteHost),
        ipAddress: tunnel.remoteHost,
        location: targetLoc,
        securityZone: 'private',
        status: tunnel.status,
        owner: `Tunnel Target (${tunnel.name})`,
        connections: 1,
      })

      connections.push({
        id: `lt-conn-fwd-${idx}`,
        from: bastionId,
        to: targetId,
        type: tunnel.remotePort === 5432 || tunnel.remotePort === 3306 || tunnel.remotePort === 6379
          ? 'database'
          : 'ssh',
        latency: Math.max(1, Math.round(tunnel.latencyMs / 2)),
        bandwidth: 250,
        status: tunnel.status === 'online' ? 'active' : 'inactive',
      })
    }
  })

  return {
    name: 'LazyTunnel SSH Topologies',
    nodes,
    connections,
    securityZones: [],
    threatEvents: [],
  }
}

/**
 * Parses LazyTunnel JSON or simple YAML tunnel definitions.
 */
export function parseLazyTunnelConfig(raw: string): NetworkTopology {
  const trimmed = raw.trim()
  const tunnels: LazyTunnelInfo[] = []

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as
      | LazyTunnelInfo[]
      | { tunnels?: Array<Record<string, unknown>> }
    const list = Array.isArray(parsed) ? parsed : parsed.tunnels ?? []
    for (const item of list) {
      const obj = item as Record<string, unknown>
      tunnels.push({
        name: String(obj.name ?? 'tunnel'),
        localPort: Number(obj.localPort ?? obj.local_port ?? 8080),
        remoteHost: String(obj.remoteHost ?? obj.remote_host ?? '127.0.0.1'),
        remotePort: Number(obj.remotePort ?? obj.remote_port ?? 80),
        sshHost: String(obj.sshHost ?? obj.ssh_host ?? obj.host ?? 'bastion.local'),
        sshPort: Number(obj.sshPort ?? obj.ssh_port ?? 22),
        status: obj.status === 'offline' ? 'offline' : 'online',
        latencyMs: Number(obj.latencyMs ?? 18),
      })
    }
  } else {
    // Simple YAML block parser for LazyTunnel configs
    let current: Partial<LazyTunnelInfo> | null = null
    for (const rawLine of trimmed.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      if (line.startsWith('- ')) {
        if (current?.name || current?.sshHost) {
          tunnels.push({
            name: current.name || `tunnel-${tunnels.length + 1}`,
            localPort: current.localPort || 8080,
            remoteHost: current.remoteHost || '127.0.0.1',
            remotePort: current.remotePort || 80,
            sshHost: current.sshHost || 'bastion.local',
            sshPort: current.sshPort || 22,
            status: 'online',
            latencyMs: 18,
          })
        }
        current = {}
        const rest = line.slice(2).trim()
        if (rest.includes(':')) {
          const [k, ...v] = rest.split(':')
          assignYamlKey(current, k.trim(), v.join(':').trim())
        }
      } else if (current && line.includes(':')) {
        const [k, ...v] = line.split(':')
        assignYamlKey(current, k.trim(), v.join(':').trim())
      }
    }
    if (current?.name || current?.sshHost) {
      tunnels.push({
        name: current.name || `tunnel-${tunnels.length + 1}`,
        localPort: current.localPort || 8080,
        remoteHost: current.remoteHost || '127.0.0.1',
        remotePort: current.remotePort || 80,
        sshHost: current.sshHost || 'bastion.local',
        sshPort: current.sshPort || 22,
        status: 'online',
        latencyMs: 18,
      })
    }
  }

  return buildLazyTunnelTopology(tunnels)
}

function assignYamlKey(target: Partial<LazyTunnelInfo>, key: string, rawVal: string) {
  const val = rawVal.replace(/^["']|["']$/g, '')
  switch (key) {
    case 'name':
      target.name = val
      break
    case 'ssh_host':
    case 'sshHost':
    case 'host':
      target.sshHost = val
      break
    case 'ssh_port':
    case 'sshPort':
      target.sshPort = Number(val) || 22
      break
    case 'local_port':
    case 'localPort':
      target.localPort = Number(val) || 8080
      break
    case 'remote_host':
    case 'remoteHost':
      target.remoteHost = val
      break
    case 'remote_port':
    case 'remotePort':
      target.remotePort = Number(val) || 80
      break
  }
}

export function parseNetOpsJSON(raw: string): NetworkTopology {
  const parsed = JSON.parse(raw) as Partial<NetworkTopology>
  if (!Array.isArray(parsed.nodes)) {
    throw new Error('Invalid NetOps JSON: missing "nodes" array')
  }
  return {
    name: parsed.name || 'Imported NetOps JSON',
    nodes: parsed.nodes,
    connections: Array.isArray(parsed.connections) ? parsed.connections : [],
    securityZones: Array.isArray(parsed.securityZones) ? parsed.securityZones : [],
    threatEvents: Array.isArray(parsed.threatEvents) ? parsed.threatEvents : [],
  }
}

export const EXAMPLE_TERRAFORM = JSON.stringify(
  {
    version: 4,
    resources: [
      {
        type: 'aws_lb',
        name: 'edge_alb',
        instances: [
          {
            attributes: {
              id: 'alb-edge-1',
              name: 'prod-edge-alb',
              dns_name: '54.210.10.20',
              availability_zone: 'us-east-1a',
            },
          },
        ],
      },
      {
        type: 'aws_instance',
        name: 'api_server',
        instances: [
          {
            attributes: {
              id: 'i-api-01',
              public_ip: '52.23.45.101',
              availability_zone: 'us-east-1b',
              tags: { Name: 'prod-api-01' },
            },
          },
          {
            attributes: {
              id: 'i-api-02',
              public_ip: '54.183.22.99',
              availability_zone: 'us-west-1a',
              tags: { Name: 'prod-api-west' },
            },
          },
        ],
      },
      {
        type: 'aws_db_instance',
        name: 'primary_pg',
        instances: [
          {
            attributes: {
              id: 'rds-pg-01',
              identifier: 'prod-postgres-primary',
              endpoint: '10.0.12.50',
              availability_zone: 'us-east-1c',
            },
          },
        ],
      },
    ],
  },
  null,
  2
)

export const EXAMPLE_ANSIBLE = `[loadbalancers]
edge-lb-01 ansible_host=54.210.12.10 region=us-east-1

[webservers]
web-east-01 ansible_host=52.23.45.67 region=us-east-1
web-west-01 ansible_host=54.183.22.10 region=us-west-1
web-eu-01 ansible_host=3.120.45.12 region=eu-central-1

[databases]
pg-primary ansible_host=10.0.20.10 region=us-east-1

[firewalls]
bastion-01 ansible_host=34.200.10.5 region=us-east-1`

export const EXAMPLE_LAZYTUNNEL = `tunnels:
  - name: prod-postgres
    ssh_host: bastion.us-east.example.com
    ssh_port: 22
    local_port: 5432
    remote_host: db.internal.prod
    remote_port: 5432
  - name: k8s-dashboard
    ssh_host: jump.eu-west.example.com
    ssh_port: 2222
    local_port: 8443
    remote_host: k8s.internal.eu
    remote_port: 443`
