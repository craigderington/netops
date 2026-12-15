package main

import (
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"
)

// AlertEngine evaluates custom alert rules and tracks triggered notifications
type AlertEngine struct {
	mu       sync.RWMutex
	rules    []AlertRule
	alerts   []AlertEvent
	cooldown map[string]time.Time
}

func NewAlertEngine() *AlertEngine {
	return &AlertEngine{
		rules: []AlertRule{
			{
				ID:        "rule-high-conns",
				Name:      "High Connection Count",
				Enabled:   true,
				Metric:    "connections_gt",
				Threshold: 20,
				Severity:  "medium",
			},
			{
				ID:       "rule-threat-high",
				Name:     "High / Critical Threat Detected",
				Enabled:  true,
				Metric:   "threat_severity",
				Value:    "high",
				Severity: "critical",
			},
			{
				ID:       "rule-node-offline",
				Name:     "Node Offline Alert",
				Enabled:  true,
				Metric:   "node_offline",
				Severity: "low",
			},
		},
		alerts:   []AlertEvent{},
		cooldown: make(map[string]time.Time),
	}
}

func (e *AlertEngine) ListRules() []AlertRule {
	e.mu.RLock()
	defer e.mu.RUnlock()
	out := make([]AlertRule, len(e.rules))
	copy(out, e.rules)
	return out
}

func (e *AlertEngine) AddRule(rule AlertRule) AlertRule {
	e.mu.Lock()
	defer e.mu.Unlock()
	if rule.ID == "" {
		rule.ID = fmt.Sprintf("rule-%d", time.Now().UnixNano())
	}
	if rule.Severity == "" {
		rule.Severity = "medium"
	}
	e.rules = append(e.rules, rule)
	return rule
}

func (e *AlertEngine) DeleteRule(id string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	for i, r := range e.rules {
		if r.ID == id {
			e.rules = append(e.rules[:i], e.rules[i+1:]...)
			return true
		}
	}
	return false
}

func (e *AlertEngine) ListAlerts() []AlertEvent {
	e.mu.RLock()
	defer e.mu.RUnlock()
	out := make([]AlertEvent, len(e.alerts))
	copy(out, e.alerts)
	return out
}

func (e *AlertEngine) Acknowledge(id string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	for i := range e.alerts {
		if e.alerts[i].ID == id {
			e.alerts[i].Acknowledged = true
			return true
		}
	}
	return false
}

func (e *AlertEngine) shouldEmit(ruleID, entityID string, now time.Time) bool {
	key := ruleID + ":" + entityID
	if last, ok := e.cooldown[key]; ok && now.Sub(last) < 60*time.Second {
		return false
	}
	e.cooldown[key] = now
	return true
}

func (e *AlertEngine) recordAlert(ev AlertEvent) {
	e.alerts = append([]AlertEvent{ev}, e.alerts...)
	if len(e.alerts) > 100 {
		e.alerts = e.alerts[:100]
	}
}

// EvaluateNode checks rules against a discovered or updated node
func (e *AlertEngine) EvaluateNode(node *NetworkNode, eventType string) []AlertEvent {
	e.mu.Lock()
	defer e.mu.Unlock()

	now := time.Now()
	var triggered []AlertEvent

	for _, rule := range e.rules {
		if !rule.Enabled {
			continue
		}

		switch rule.Metric {
		case "new_node":
			if eventType == "new" && e.shouldEmit(rule.ID, node.ID, now) {
				ev := AlertEvent{
					ID:        fmt.Sprintf("alert-%d", now.UnixNano()),
					RuleID:    rule.ID,
					RuleName:  rule.Name,
					Severity:  rule.Severity,
					Message:   fmt.Sprintf("New node discovered: %s (%s)", node.Name, node.IPAddress),
					NodeID:    node.ID,
					Timestamp: now.UTC().Format(time.RFC3339),
				}
				e.recordAlert(ev)
				triggered = append(triggered, ev)
			}

		case "node_offline":
			if eventType == "offline" && e.shouldEmit(rule.ID, node.ID, now) {
				ev := AlertEvent{
					ID:        fmt.Sprintf("alert-%d", now.UnixNano()),
					RuleID:    rule.ID,
					RuleName:  rule.Name,
					Severity:  rule.Severity,
					Message:   fmt.Sprintf("Node went offline: %s (%s)", node.Name, node.IPAddress),
					NodeID:    node.ID,
					Timestamp: now.UTC().Format(time.RFC3339),
				}
				e.recordAlert(ev)
				triggered = append(triggered, ev)
			}

		case "connections_gt":
			if rule.Threshold > 0 && node.Connections > rule.Threshold && e.shouldEmit(rule.ID, node.ID, now) {
				ev := AlertEvent{
					ID:        fmt.Sprintf("alert-%d", now.UnixNano()),
					RuleID:    rule.ID,
					RuleName:  rule.Name,
					Severity:  rule.Severity,
					Message:   fmt.Sprintf("%s (%s) has %d active connections (> %d)", node.Name, node.IPAddress, node.Connections, rule.Threshold),
					NodeID:    node.ID,
					Timestamp: now.UTC().Format(time.RFC3339),
				}
				e.recordAlert(ev)
				triggered = append(triggered, ev)
			}

		case "port_match":
			targetPort, err := strconv.Atoi(strings.TrimSpace(rule.Value))
			if err == nil && targetPort > 0 && node.RemotePort == targetPort && e.shouldEmit(rule.ID, node.ID, now) {
				ev := AlertEvent{
					ID:        fmt.Sprintf("alert-%d", now.UnixNano()),
					RuleID:    rule.ID,
					RuleName:  rule.Name,
					Severity:  rule.Severity,
					Message:   fmt.Sprintf("Matched monitored port %d on %s (%s)", targetPort, node.Name, node.IPAddress),
					NodeID:    node.ID,
					Timestamp: now.UTC().Format(time.RFC3339),
				}
				e.recordAlert(ev)
				triggered = append(triggered, ev)
			}
		}
	}

	return triggered
}

func severityRank(s string) int {
	switch strings.ToLower(s) {
	case "critical":
		return 4
	case "high":
		return 3
	case "medium":
		return 2
	case "low":
		return 1
	default:
		return 0
	}
}

// EvaluateThreat checks threat_severity rules against an incoming ThreatEvent
func (e *AlertEngine) EvaluateThreat(threat ThreatEvent) []AlertEvent {
	e.mu.Lock()
	defer e.mu.Unlock()

	now := time.Now()
	var triggered []AlertEvent

	for _, rule := range e.rules {
		if !rule.Enabled || rule.Metric != "threat_severity" {
			continue
		}
		minRank := severityRank(rule.Value)
		if minRank == 0 {
			minRank = 3 // default high
		}
		if severityRank(threat.Severity) >= minRank && e.shouldEmit(rule.ID, threat.NodeID, now) {
			ev := AlertEvent{
				ID:        fmt.Sprintf("alert-%d", now.UnixNano()),
				RuleID:    rule.ID,
				RuleName:  rule.Name,
				Severity:  rule.Severity,
				Message:   fmt.Sprintf("[%s] %s", strings.ToUpper(threat.Severity), threat.Message),
				NodeID:    threat.NodeID,
				Timestamp: now.UTC().Format(time.RFC3339),
			}
			e.recordAlert(ev)
			triggered = append(triggered, ev)
		}
	}

	return triggered
}
