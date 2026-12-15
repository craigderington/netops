package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// HistoryStore persists timestamped topology snapshots in JSONL format for timeline replay
type HistoryStore struct {
	mu           sync.RWMutex
	filePath     string
	maxSnapshots int
	snapshots    []HistorySnapshot
}

func NewHistoryStore(filePath string, maxSnapshots int) *HistoryStore {
	if maxSnapshots <= 0 {
		maxSnapshots = 500
	}
	hs := &HistoryStore{
		filePath:     filePath,
		maxSnapshots: maxSnapshots,
		snapshots:    []HistorySnapshot{},
	}
	if filePath != "" {
		hs.loadFromDisk()
	}
	return hs
}

func (h *HistoryStore) loadFromDisk() {
	f, err := os.Open(h.filePath)
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	// Allow snapshots up to 2MB
	scanner.Buffer(make([]byte, 64*1024), 2*1024*1024)

	var loaded []HistorySnapshot
	for scanner.Scan() {
		var snap HistorySnapshot
		if err := json.Unmarshal(scanner.Bytes(), &snap); err == nil {
			loaded = append(loaded, snap)
		}
	}

	if len(loaded) > h.maxSnapshots {
		loaded = loaded[len(loaded)-h.maxSnapshots:]
	}
	h.snapshots = loaded
}

// Record saves a snapshot in memory and appends it to disk
func (h *HistoryStore) Record(nodes []*NetworkNode, connections []WSConnection, threats []ThreatEvent) HistorySnapshot {
	snap := HistorySnapshot{
		ID:           fmt.Sprintf("snap-%d", time.Now().UnixNano()),
		Timestamp:    time.Now().UTC().Format(time.RFC3339),
		Nodes:        nodes,
		Connections:  connections,
		ThreatEvents: threats,
	}

	h.mu.Lock()
	defer h.mu.Unlock()

	h.snapshots = append(h.snapshots, snap)
	compacted := false
	if len(h.snapshots) > h.maxSnapshots {
		h.snapshots = h.snapshots[len(h.snapshots)-h.maxSnapshots:]
		compacted = true
	}

	if h.filePath != "" {
		if compacted {
			h.rewriteDiskLocked()
		} else {
			h.appendDiskLocked(snap)
		}
	}

	return snap
}

func (h *HistoryStore) appendDiskLocked(snap HistorySnapshot) {
	if err := os.MkdirAll(filepath.Dir(h.filePath), 0o755); err != nil {
		return
	}
	f, err := os.OpenFile(h.filePath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()

	if data, err := json.Marshal(snap); err == nil {
		_, _ = f.Write(append(data, '\n'))
	}
}

func (h *HistoryStore) rewriteDiskLocked() {
	if err := os.MkdirAll(filepath.Dir(h.filePath), 0o755); err != nil {
		return
	}
	tmpPath := h.filePath + ".tmp"
	f, err := os.Create(tmpPath)
	if err != nil {
		return
	}
	for _, snap := range h.snapshots {
		if data, err := json.Marshal(snap); err == nil {
			_, _ = f.Write(append(data, '\n'))
		}
	}
	_ = f.Close()
	_ = os.Rename(tmpPath, h.filePath)
}

func (h *HistoryStore) List(limit int) []HistorySnapshot {
	h.mu.RLock()
	defer h.mu.RUnlock()

	if limit <= 0 || limit >= len(h.snapshots) {
		out := make([]HistorySnapshot, len(h.snapshots))
		copy(out, h.snapshots)
		return out
	}
	start := len(h.snapshots) - limit
	out := make([]HistorySnapshot, limit)
	copy(out, h.snapshots[start:])
	return out
}

func (h *HistoryStore) Clear() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.snapshots = []HistorySnapshot{}
	if h.filePath != "" {
		_ = os.Remove(h.filePath)
	}
}
