package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"
)

type cachedThreatReport struct {
	report    ThreatIntelReport
	expiresAt time.Time
}

// ThreatIntelService queries AbuseIPDB and VirusTotal with TTL caching
type ThreatIntelService struct {
	abuseIPDBKey  string
	virusTotalKey string
	threshold     int
	client        *http.Client

	mu      sync.RWMutex
	cache   map[string]cachedThreatReport
	threats []ThreatEvent
}

func NewThreatIntelService() *ThreatIntelService {
	threshold := 25
	if raw := os.Getenv("THREAT_SCORE_THRESHOLD"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v >= 0 {
			threshold = v
		}
	}
	return &ThreatIntelService{
		abuseIPDBKey:  os.Getenv("ABUSEIPDB_API_KEY"),
		virusTotalKey: os.Getenv("VIRUSTOTAL_API_KEY"),
		threshold:     threshold,
		client:        &http.Client{Timeout: 6 * time.Second},
		cache:         make(map[string]cachedThreatReport),
		threats:       []ThreatEvent{},
	}
}

func (s *ThreatIntelService) IsConfigured() bool {
	return s.abuseIPDBKey != "" || s.virusTotalKey != ""
}

func (s *ThreatIntelService) ListThreats() []ThreatEvent {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]ThreatEvent, len(s.threats))
	copy(out, s.threats)
	return out
}

func (s *ThreatIntelService) RecordThreat(ev ThreatEvent) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.threats = append([]ThreatEvent{ev}, s.threats...)
	if len(s.threats) > 100 {
		s.threats = s.threats[:100]
	}
}

// CheckIP queries AbuseIPDB and/or VirusTotal (cached for 1 hour)
func (s *ThreatIntelService) CheckIP(ip string) (ThreatIntelReport, *ThreatEvent) {
	s.mu.RLock()
	if entry, ok := s.cache[ip]; ok && time.Now().Before(entry.expiresAt) {
		s.mu.RUnlock()
		return entry.report, nil
	}
	s.mu.RUnlock()

	now := time.Now().UTC()
	report := ThreatIntelReport{
		IP:         ip,
		Score:      0,
		Severity:   "low",
		Sources:    []string{},
		Categories: []string{},
		CheckedAt:  now.Format(time.RFC3339),
		Configured: s.IsConfigured(),
	}

	if !s.IsConfigured() {
		report.Note = "Set ABUSEIPDB_API_KEY and/or VIRUSTOTAL_API_KEY on the backend to enable live threat intelligence lookups."
		return report, nil
	}

	maxScore := 0

	if s.abuseIPDBKey != "" {
		if conf, reports, err := s.queryAbuseIPDB(ip); err == nil {
			report.Sources = append(report.Sources, "AbuseIPDB")
			report.AbuseConfidence = &conf
			report.ReportsCount += reports
			if conf > maxScore {
				maxScore = conf
			}
		}
	}

	if s.virusTotalKey != "" {
		if mal, susp, err := s.queryVirusTotal(ip); err == nil {
			report.Sources = append(report.Sources, "VirusTotal")
			report.VTMalicious = &mal
			report.VTSuspicious = &susp
			vtScore := mal*15 + susp*5
			if vtScore > 100 {
				vtScore = 100
			}
			if vtScore > maxScore {
				maxScore = vtScore
			}
		}
	}

	report.Score = maxScore
	report.Severity = scoreToSeverity(maxScore)

	s.mu.Lock()
	s.cache[ip] = cachedThreatReport{
		report:    report,
		expiresAt: time.Now().Add(1 * time.Hour),
	}
	s.mu.Unlock()

	if report.Score >= s.threshold {
		ev := ThreatEvent{
			ID:        fmt.Sprintf("ti-%s-%d", ip, now.Unix()),
			Type:      "intrusion",
			Timestamp: now.Format(time.RFC3339),
			NodeID:    ip,
			Severity:  report.Severity,
			Message:   fmt.Sprintf("Threat intel flagged %s with risk score %d/100 (%v)", ip, report.Score, report.Sources),
		}
		s.RecordThreat(ev)
		return report, &ev
	}

	return report, nil
}

func scoreToSeverity(score int) string {
	switch {
	case score >= 75:
		return "critical"
	case score >= 50:
		return "high"
	case score >= 25:
		return "medium"
	default:
		return "low"
	}
}

func (s *ThreatIntelService) queryAbuseIPDB(ip string) (int, int, error) {
	req, err := http.NewRequest("GET", fmt.Sprintf("https://api.abuseipdb.com/api/v2/check?ipAddress=%s&maxAgeInDays=90", ip), nil)
	if err != nil {
		return 0, 0, err
	}
	req.Header.Set("Key", s.abuseIPDBKey)
	req.Header.Set("Accept", "application/json")

	resp, err := s.client.Do(req)
	if err != nil {
		return 0, 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, 0, fmt.Errorf("abuseipdb status %d", resp.StatusCode)
	}

	var body struct {
		Data struct {
			AbuseConfidenceScore int `json:"abuseConfidenceScore"`
			TotalReports         int `json:"totalReports"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return 0, 0, err
	}
	return body.Data.AbuseConfidenceScore, body.Data.TotalReports, nil
}

func (s *ThreatIntelService) queryVirusTotal(ip string) (int, int, error) {
	req, err := http.NewRequest("GET", fmt.Sprintf("https://www.virustotal.com/api/v3/ip_addresses/%s", ip), nil)
	if err != nil {
		return 0, 0, err
	}
	req.Header.Set("x-apikey", s.virusTotalKey)

	resp, err := s.client.Do(req)
	if err != nil {
		return 0, 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, 0, fmt.Errorf("virustotal status %d", resp.StatusCode)
	}

	var body struct {
		Data struct {
			Attributes struct {
				LastAnalysisStats struct {
					Malicious  int `json:"malicious"`
					Suspicious int `json:"suspicious"`
				} `json:"last_analysis_stats"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return 0, 0, err
	}
	return body.Data.Attributes.LastAnalysisStats.Malicious,
		body.Data.Attributes.LastAnalysisStats.Suspicious,
		nil
}
