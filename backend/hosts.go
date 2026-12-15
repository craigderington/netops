package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

// AgentReport is submitted periodically by remote collector agents in multi-machine mode
type AgentReport struct {
	Host        HostInfo     `json:"host"`
	Connections []Connection `json:"connections"`
}

// HostRegistry tracks all monitored hosts (local + remote agents)
type HostRegistry struct {
	mu    sync.RWMutex
	hosts map[string]*HostInfo
}

func NewHostRegistry() *HostRegistry {
	return &HostRegistry{
		hosts: make(map[string]*HostInfo),
	}
}

func (r *HostRegistry) Upsert(host HostInfo) {
	r.mu.Lock()
	defer r.mu.Unlock()
	host.LastSeen = time.Now().UTC()
	host.Status = "online"
	cp := host
	r.hosts[host.ID] = &cp
}

func (r *HostRegistry) UpdateNodeCount(hostID string, count int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if h, ok := r.hosts[hostID]; ok {
		h.NodeCount = count
		h.LastSeen = time.Now().UTC()
		h.Status = "online"
	}
}

// List returns all hosts, marking remote agents offline if silent > 30s
func (r *HostRegistry) List() []HostInfo {
	r.mu.Lock()
	defer r.mu.Unlock()

	now := time.Now()
	out := make([]HostInfo, 0, len(r.hosts))
	for _, h := range r.hosts {
		if h.ID != "local" && now.Sub(h.LastSeen) > 30*time.Second {
			h.Status = "offline"
		}
		out = append(out, *h)
	}
	return out
}

// runAgentLoop runs this binary as a lightweight remote host collector posting to a central NetOps hub.
func runAgentLoop(cfg Config) {
	hubURL := strings.TrimRight(cfg.HubURL, "/") + "/api/agents/report"
	client := &http.Client{Timeout: 8 * time.Second}

	hostInfo := HostInfo{
		ID:        cfg.HostID,
		Name:      cfg.LocalName,
		IPAddress: cfg.LocalIP,
		Lat:       cfg.LocalLat,
		Lng:       cfg.LocalLng,
		Status:    "online",
	}

	log.Printf("Running in AGENT_MODE as host %q -> hub %s (every %s)", hostInfo.ID, hubURL, cfg.ScanInterval)
	ticker := time.NewTicker(cfg.ScanInterval)
	defer ticker.Stop()

	sendReport := func() {
		conns, err := CaptureConnections()
		if err != nil {
			log.Printf("Agent capture failed: %v", err)
			return
		}
		hostInfo.LastSeen = time.Now().UTC()
		hostInfo.NodeCount = len(conns)

		payload, err := json.Marshal(AgentReport{
			Host:        hostInfo,
			Connections: conns,
		})
		if err != nil {
			return
		}

		req, err := http.NewRequest(http.MethodPost, hubURL, bytes.NewReader(payload))
		if err != nil {
			return
		}
		req.Header.Set("Content-Type", "application/json")
		if cfg.AgentToken != "" {
			req.Header.Set("Authorization", fmt.Sprintf("Bearer %s", cfg.AgentToken))
		}

		resp, err := client.Do(req)
		if err != nil {
			log.Printf("Agent report to hub failed: %v", err)
			return
		}
		resp.Body.Close()
		if resp.StatusCode >= 300 {
			log.Printf("Hub rejected agent report: status %d", resp.StatusCode)
		}
	}

	sendReport()
	for range ticker.C {
		sendReport()
	}
}
