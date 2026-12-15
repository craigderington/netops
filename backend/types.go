package main

import (
	"sync"
	"time"
)

// Connection represents a network connection with optional TCP_INFO telemetry
type Connection struct {
	Protocol   string  `json:"protocol,omitempty"`
	LocalIP    string  `json:"localIp"`
	LocalPort  int     `json:"localPort"`
	RemoteIP   string  `json:"remoteIp"`
	RemotePort int     `json:"remotePort"`
	State      string  `json:"state"`
	Process    string  `json:"process,omitempty"`
	LatencyMs  float64 `json:"latencyMs,omitempty"`
	Bandwidth  float64 `json:"bandwidth,omitempty"` // Mbps
	Retrans    int     `json:"retrans,omitempty"`
}

// Location represents geographic coordinates
type Location struct {
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
}

// NetworkMetrics represents live telemetry for a node
type NetworkMetrics struct {
	CPU         float64 `json:"cpu"`
	Memory      float64 `json:"memory"`
	Bandwidth   float64 `json:"bandwidth"`
	Connections int     `json:"connections"`
}

// NetworkNode represents a discovered network endpoint
type NetworkNode struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	IPAddress   string          `json:"ipAddress"`
	Type        string          `json:"type"`
	Location    Location        `json:"location"`
	Owner       string          `json:"owner,omitempty"`
	ASN         string          `json:"asn,omitempty"`
	Status      string          `json:"status"`
	Connections int             `json:"connections"`
	Process     string          `json:"process,omitempty"`
	Protocol    string          `json:"protocol,omitempty"`
	RemotePort  int             `json:"remotePort,omitempty"`
	HostID      string          `json:"hostId,omitempty"`
	HostIDs     []string        `json:"hostIds,omitempty"`
	ThreatScore int             `json:"threatScore,omitempty"`
	Metrics     *NetworkMetrics `json:"metrics,omitempty"`
	FirstSeen   time.Time       `json:"firstSeen"`
	LastSeen    time.Time       `json:"lastSeen"`
}

// ThreatEvent represents a security threat tied to a node
type ThreatEvent struct {
	ID        string `json:"id"`
	Type      string `json:"type"`
	Timestamp string `json:"timestamp"`
	NodeID    string `json:"nodeId"`
	Severity  string `json:"severity"`
	Message   string `json:"message"`
}

// AlertRule defines a configurable alert condition
type AlertRule struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Enabled   bool   `json:"enabled"`
	Metric    string `json:"metric"` // connections_gt, node_offline, new_node, threat_severity, port_match
	Threshold int    `json:"threshold,omitempty"`
	Value     string `json:"value,omitempty"`
	Severity  string `json:"severity"` // low, medium, high, critical
}

// AlertEvent represents a triggered alert notification
type AlertEvent struct {
	ID           string `json:"id"`
	RuleID       string `json:"ruleId"`
	RuleName     string `json:"ruleName"`
	Severity     string `json:"severity"`
	Message      string `json:"message"`
	NodeID       string `json:"nodeId,omitempty"`
	Timestamp    string `json:"timestamp"`
	Acknowledged bool   `json:"acknowledged"`
}

// ThreatIntelReport is returned by AbuseIPDB / VirusTotal lookups
type ThreatIntelReport struct {
	IP              string   `json:"ip"`
	Score           int      `json:"score"`
	Severity        string   `json:"severity"`
	Sources         []string `json:"sources"`
	Categories      []string `json:"categories"`
	ReportsCount    int      `json:"reportsCount"`
	AbuseConfidence *int     `json:"abuseConfidence,omitempty"`
	VTMalicious     *int     `json:"vtMalicious,omitempty"`
	VTSuspicious    *int     `json:"vtSuspicious,omitempty"`
	CheckedAt       string   `json:"checkedAt"`
	Configured      bool     `json:"configured"`
	Note            string   `json:"note,omitempty"`
}

// HostInfo tracks a monitored machine in multi-machine mode
type HostInfo struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	IPAddress string    `json:"ipAddress"`
	Lat       float64   `json:"lat"`
	Lng       float64   `json:"lng"`
	Status    string    `json:"status"`
	LastSeen  time.Time `json:"lastSeen"`
	NodeCount int       `json:"nodeCount"`
}

// PacketStats summarizes interface throughput and packet telemetry
type PacketStats struct {
	TotalRxBytes    uint64  `json:"totalRxBytes"`
	TotalTxBytes    uint64  `json:"totalTxBytes"`
	RxMbps          float64 `json:"rxMbps"`
	TxMbps          float64 `json:"txMbps"`
	ActiveFlows     int     `json:"activeFlows"`
	TotalRetransmit int     `json:"totalRetransmits"`
	CaptureMode     string  `json:"captureMode"`
	UpdatedAt       string  `json:"updatedAt"`
}

// HistorySnapshot stores a timestamped topology frame for timeline replay
type HistorySnapshot struct {
	ID           string         `json:"id"`
	Timestamp    string         `json:"timestamp"`
	HostID       string         `json:"hostId,omitempty"`
	Nodes        []*NetworkNode `json:"nodes"`
	Connections  []WSConnection `json:"connections"`
	ThreatEvents []ThreatEvent  `json:"threatEvents"`
}

// LazyTunnelInfo describes a configured SSH tunnel and its probed health
type LazyTunnelInfo struct {
	Name       string `json:"name"`
	LocalPort  int    `json:"localPort"`
	RemoteHost string `json:"remoteHost"`
	RemotePort int    `json:"remotePort"`
	SSHHost    string `json:"sshHost"`
	SSHPort    int    `json:"sshPort"`
	Status     string `json:"status"`
	LatencyMs  int64  `json:"latencyMs"`
}

// WSMessage represents a WebSocket message
type WSMessage struct {
	Type        string         `json:"type"`
	Node        *NetworkNode   `json:"node,omitempty"`
	Nodes       []*NetworkNode `json:"nodes,omitempty"`
	Connections []WSConnection `json:"connections,omitempty"`
	Threats     []ThreatEvent  `json:"threats,omitempty"`
	Threat      *ThreatEvent   `json:"threat,omitempty"`
	Alert       *AlertEvent    `json:"alert,omitempty"`
	Hosts       []HostInfo     `json:"hosts,omitempty"`
	PacketStats *PacketStats   `json:"packetStats,omitempty"`
	ID          string         `json:"id,omitempty"`
}

// WSConnection represents a connection relationship
type WSConnection struct {
	From      string  `json:"from"`                // node id
	To        string  `json:"to"`                  // node id
	Type      string  `json:"type,omitempty"`      // ssh, http, https, database, vpn
	Latency   float64 `json:"latency,omitempty"`   // ms
	Bandwidth float64 `json:"bandwidth,omitempty"` // Mbps
}

// NodeStore manages active nodes with concurrency safety
type NodeStore struct {
	mu    sync.RWMutex
	Nodes map[string]*NetworkNode
}

func NewNodeStore() *NodeStore {
	return &NodeStore{
		Nodes: make(map[string]*NetworkNode),
	}
}

func (s *NodeStore) Lock()    { s.mu.Lock() }
func (s *NodeStore) Unlock()  { s.mu.Unlock() }
func (s *NodeStore) RLock()   { s.mu.RLock() }
func (s *NodeStore) RUnlock() { s.mu.RUnlock() }

// Snapshot returns copies of all stored nodes safe for concurrent JSON serialization.
func (s *NodeStore) Snapshot() []*NetworkNode {
	s.mu.RLock()
	defer s.mu.RUnlock()

	nodes := make([]*NetworkNode, 0, len(s.Nodes))
	for _, node := range s.Nodes {
		copyNode := *node
		if len(node.HostIDs) > 0 {
			copyNode.HostIDs = append([]string(nil), node.HostIDs...)
		}
		if node.Metrics != nil {
			m := *node.Metrics
			copyNode.Metrics = &m
		}
		nodes = append(nodes, &copyNode)
	}
	return nodes
}

// LogMessage represents a log entry to be sent to clients
type LogMessage struct {
	Level   string `json:"level"`   // info, warn, error
	Message string `json:"message"` // log message
}
