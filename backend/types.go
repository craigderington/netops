package main

import (
	"sync"
	"time"
)

// Connection represents a network connection
type Connection struct {
	Protocol   string `json:"protocol,omitempty"`
	LocalIP    string `json:"localIp"`
	LocalPort  int    `json:"localPort"`
	RemoteIP   string `json:"remoteIp"`
	RemotePort int    `json:"remotePort"`
	State      string `json:"state"`
	Process    string `json:"process,omitempty"`
}

// Location represents geographic coordinates
type Location struct {
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
}

// NetworkNode represents a discovered network endpoint
type NetworkNode struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	IPAddress   string    `json:"ipAddress"`
	Type        string    `json:"type"`
	Location    Location  `json:"location"`
	Owner       string    `json:"owner,omitempty"`
	ASN         string    `json:"asn,omitempty"`
	Status      string    `json:"status"`
	Connections int       `json:"connections"`
	Process     string    `json:"process,omitempty"`
	FirstSeen   time.Time `json:"firstSeen"`
	LastSeen    time.Time `json:"lastSeen"`
}

// WSMessage represents a WebSocket message
type WSMessage struct {
	Type        string         `json:"type"`
	Node        *NetworkNode   `json:"node,omitempty"`
	Nodes       []*NetworkNode `json:"nodes,omitempty"`
	Connections []WSConnection `json:"connections,omitempty"`
	ID          string         `json:"id,omitempty"`
}

// WSConnection represents a connection relationship
type WSConnection struct {
	From string `json:"from"`           // node id
	To   string `json:"to"`             // node id
	Type string `json:"type,omitempty"` // ssh, http, https, database, vpn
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
		nodes = append(nodes, &copyNode)
	}
	return nodes
}

// LogMessage represents a log entry to be sent to clients
type LogMessage struct {
	Level   string `json:"level"`   // info, warn, error
	Message string `json:"message"` // log message
}
