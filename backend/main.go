package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port                string
	ScanInterval        time.Duration
	LocalName           string
	LocalIP             string
	LocalLat            float64
	LocalLng            float64
	HostID              string
	AgentMode           bool
	HubURL              string
	AgentToken          string
	HistoryFile         string
	HistoryMaxSnapshots int
	LazyTunnelConfig    string
}

func loadConfig() Config {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8081"
	}

	scanSeconds := 5
	if raw := os.Getenv("SCAN_INTERVAL"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			scanSeconds = parsed
		}
	}

	hostName, _ := os.Hostname()
	localName := os.Getenv("LOCAL_NAME")
	if localName == "" {
		if hostName != "" {
			localName = fmt.Sprintf("Local Host (%s)", hostName)
		} else {
			localName = "Local Machine"
		}
	}

	hostID := os.Getenv("HOST_ID")
	if hostID == "" {
		if strings.EqualFold(os.Getenv("AGENT_MODE"), "true") && hostName != "" {
			hostID = "host-" + hostName
		} else {
			hostID = "local"
		}
	}

	localIP := os.Getenv("LOCAL_IP")
	if localIP == "" {
		localIP = detectLocalIP()
	}

	lat, latOk := parseEnvFloat("LOCAL_LAT")
	lng, lngOk := parseEnvFloat("LOCAL_LNG")
	if !latOk || !lngOk {
		if selfGeo, err := LookupSelfGeoIP(); err == nil && (selfGeo.Location.Lat != 0 || selfGeo.Location.Lng != 0) {
			lat = selfGeo.Location.Lat
			lng = selfGeo.Location.Lng
			if os.Getenv("LOCAL_NAME") == "" && selfGeo.City != "" {
				localName = fmt.Sprintf("Local Host (%s)", selfGeo.City)
			}
		} else {
			lat = 39.8283
			lng = -98.5795
		}
	}

	historyFile := os.Getenv("HISTORY_FILE")
	if historyFile == "" {
		historyFile = "./data/history.jsonl"
	}
	historyMax := 500
	if raw := os.Getenv("HISTORY_MAX_SNAPSHOTS"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 {
			historyMax = v
		}
	}

	return Config{
		Port:                port,
		ScanInterval:        time.Duration(scanSeconds) * time.Second,
		LocalName:           localName,
		LocalIP:             localIP,
		LocalLat:            lat,
		LocalLng:            lng,
		HostID:              hostID,
		AgentMode:           strings.EqualFold(os.Getenv("AGENT_MODE"), "true"),
		HubURL:              os.Getenv("HUB_URL"),
		AgentToken:          os.Getenv("AGENT_TOKEN"),
		HistoryFile:         historyFile,
		HistoryMaxSnapshots: historyMax,
		LazyTunnelConfig:    os.Getenv("LAZYTUNNEL_CONFIG"),
	}
}

func parseEnvFloat(key string) (float64, bool) {
	raw := os.Getenv(key)
	if raw == "" {
		return 0, false
	}
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil {
		return 0, false
	}
	return v, true
}

func detectLocalIP() string {
	conn, err := net.Dial("udp", "8.8.8.8:80")
	if err == nil {
		defer conn.Close()
		if addr, ok := conn.LocalAddr().(*net.UDPAddr); ok && addr.IP != nil {
			return addr.IP.String()
		}
	}

	addrs, err := net.InterfaceAddrs()
	if err == nil {
		for _, a := range addrs {
			if ipNet, ok := a.(*net.IPNet); ok && !ipNet.IP.IsLoopback() && ipNet.IP.To4() != nil {
				return ipNet.IP.String()
			}
		}
	}

	return "127.0.0.1"
}

type AppContext struct {
	cfg         Config
	hub         *WSHub
	logHub      *LogHub
	store       *NodeStore
	alerts      *AlertEngine
	threatIntel *ThreatIntelService
	history     *HistoryStore
	hosts       *HostRegistry
	packets     *PacketTelemetry
}

func main() {
	cfg := loadConfig()

	// Remote collector agent mode (multi-machine support)
	if cfg.AgentMode {
		if cfg.HubURL == "" {
			log.Fatal("AGENT_MODE=true requires HUB_URL (e.g. http://hub-host:8081)")
		}
		runAgentLoop(cfg)
		return
	}

	app := &AppContext{
		cfg:         cfg,
		hub:         NewWSHub(),
		logHub:      NewLogHub(),
		store:       NewNodeStore(),
		alerts:      NewAlertEngine(),
		threatIntel: NewThreatIntelService(),
		history:     NewHistoryStore(cfg.HistoryFile, cfg.HistoryMaxSnapshots),
		hosts:       NewHostRegistry(),
		packets:     NewPacketTelemetry(),
	}

	// Register local host node
	localNode := &NetworkNode{
		ID:          cfg.HostID,
		Name:        cfg.LocalName,
		IPAddress:   cfg.LocalIP,
		Type:        "endpoint",
		Location:    Location{Lat: cfg.LocalLat, Lng: cfg.LocalLng},
		Status:      "online",
		HostID:      cfg.HostID,
		HostIDs:     []string{cfg.HostID},
		Connections: 0,
		FirstSeen:   time.Now(),
		LastSeen:    time.Now(),
	}
	app.store.Lock()
	app.store.Nodes[cfg.HostID] = localNode
	app.store.Unlock()

	app.hosts.Upsert(HostInfo{
		ID:        cfg.HostID,
		Name:      cfg.LocalName,
		IPAddress: cfg.LocalIP,
		Lat:       cfg.LocalLat,
		Lng:       cfg.LocalLng,
	})

	// Start WebSocket hubs & monitoring loop
	go app.hub.Run()
	go app.logHub.Run()
	go app.monitorLoop()

	// Register HTTP & WebSocket routes
	mux := app.buildRouter()

	addr := ":" + cfg.Port
	log.Printf("NetOps backend starting on %s", addr)
	log.Printf("WebSocket endpoint: ws://localhost%s/ws", addr)
	log.Printf("Log stream endpoint: ws://localhost%s/logs", addr)
	app.logHub.BroadcastLog("info", fmt.Sprintf("NetOps backend started on %s", addr))
	if err := http.ListenAndServe(addr, withCORS(mux)); err != nil {
		log.Fatal("Server failed to start:", err)
	}
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (a *AppContext) buildRouter() *http.ServeMux {
	mux := http.NewServeMux()

	mux.HandleFunc("/ws", HandleWebSocket(a.hub, a.store, a.threatIntel, a.hosts, a.packets))
	mux.HandleFunc("/logs", HandleLogStream(a.logHub))
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("OK"))
	})

	// Alert Rules API
	mux.HandleFunc("/api/alerts/rules", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			writeJSON(w, http.StatusOK, a.alerts.ListRules())
		case http.MethodPost:
			var rule AlertRule
			if err := json.NewDecoder(r.Body).Decode(&rule); err != nil {
				http.Error(w, "invalid rule payload", http.StatusBadRequest)
				return
			}
			created := a.alerts.AddRule(rule)
			writeJSON(w, http.StatusCreated, created)
		default:
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		}
	})

	mux.HandleFunc("/api/alerts/rules/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodDelete {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		id := strings.TrimPrefix(r.URL.Path, "/api/alerts/rules/")
		if !a.alerts.DeleteRule(id) {
			http.Error(w, "rule not found", http.StatusNotFound)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
	})

	mux.HandleFunc("/api/alerts", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, a.alerts.ListAlerts())
	})

	mux.HandleFunc("/api/alerts/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || !strings.HasSuffix(r.URL.Path, "/ack") {
			http.Error(w, "not found", http.StatusNotFound)
			return
		}
		id := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/alerts/"), "/ack")
		if !a.alerts.Acknowledge(id) {
			http.Error(w, "alert not found", http.StatusNotFound)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "acknowledged"})
	})

	// Threat Intelligence API
	mux.HandleFunc("/api/threat-intel/", func(w http.ResponseWriter, r *http.Request) {
		ip := strings.TrimPrefix(r.URL.Path, "/api/threat-intel/")
		if net.ParseIP(ip) == nil {
			http.Error(w, "invalid IP address", http.StatusBadRequest)
			return
		}
		report, threatEv := a.threatIntel.CheckIP(ip)
		if threatEv != nil {
			a.hub.BroadcastThreatAdd(*threatEv)
			for _, ev := range a.alerts.EvaluateThreat(*threatEv) {
				a.hub.BroadcastAlert(ev)
			}
		}
		writeJSON(w, http.StatusOK, report)
	})

	// Historical Replay API
	mux.HandleFunc("/api/history", func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			limit := 150
			if raw := r.URL.Query().Get("limit"); raw != "" {
				if v, err := strconv.Atoi(raw); err == nil && v > 0 {
					limit = v
				}
			}
			writeJSON(w, http.StatusOK, a.history.List(limit))
		case http.MethodDelete:
			a.history.Clear()
			writeJSON(w, http.StatusOK, map[string]string{"status": "cleared"})
		default:
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		}
	})

	// Multi-machine Hosts & Agent Ingestion API
	mux.HandleFunc("/api/hosts", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, a.hosts.List())
	})

	mux.HandleFunc("/api/agents/report", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if a.cfg.AgentToken != "" {
			expected := "Bearer " + a.cfg.AgentToken
			if r.Header.Get("Authorization") != expected {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
		}

		var report AgentReport
		if err := json.NewDecoder(r.Body).Decode(&report); err != nil {
			http.Error(w, "invalid agent report", http.StatusBadRequest)
			return
		}
		if report.Host.ID == "" {
			http.Error(w, "missing host id", http.StatusBadRequest)
			return
		}

		a.ingestAgentReport(report)
		writeJSON(w, http.StatusAccepted, map[string]string{"status": "accepted"})
	})

	// LazyTunnel SSH Manager API
	mux.HandleFunc("/api/lazytunnel/tunnels", func(w http.ResponseWriter, r *http.Request) {
		tunnels, err := LoadLazyTunnels(a.cfg.LazyTunnelConfig)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, tunnels)
	})

	// Packet Capture & Traffic Telemetry API
	mux.HandleFunc("/api/packets/stats", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, a.packets.Latest())
	})

	return mux
}

func (a *AppContext) monitorLoop() {
	ticker := time.NewTicker(a.cfg.ScanInterval)
	defer ticker.Stop()

	startMsg := fmt.Sprintf("Network monitoring started (scanning every %s)", a.cfg.ScanInterval)
	log.Println(startMsg)
	a.logHub.BroadcastLog("info", startMsg)

	for range ticker.C {
		connections, err := CaptureConnections()
		if err != nil {
			errMsg := fmt.Sprintf("Failed to capture connections: %v", err)
			log.Println(errMsg)
			a.logHub.BroadcastLog("error", errMsg)
			continue
		}

		statusMsg := fmt.Sprintf("Found %d active connections", len(connections))
		log.Println(statusMsg)
		a.logHub.BroadcastLog("info", statusMsg)

		stats := a.packets.Sample(connections)
		a.hub.BroadcastPacketStats(stats)

		wsConnections := a.ingestConnections(a.cfg.HostID, connections)
		a.hosts.UpdateNodeCount(a.cfg.HostID, len(wsConnections))
		a.hub.BroadcastHostsUpdate(a.hosts.List())

		// Prune stale nodes and broadcast updates
		a.pruneStaleNodes()

		// Broadcast updated connection topology & persist historical snapshot
		a.hub.BroadcastConnectionUpdate(wsConnections)
		a.history.Record(a.store.Snapshot(), wsConnections, a.threatIntel.ListThreats())
	}
}

func (a *AppContext) ingestAgentReport(report AgentReport) {
	a.hosts.Upsert(report.Host)

	// Ensure remote host itself appears as a node on the map
	a.store.Lock()
	hostNode, exists := a.store.Nodes[report.Host.ID]
	now := time.Now()
	if !exists {
		hostNode = &NetworkNode{
			ID:        report.Host.ID,
			Name:      report.Host.Name,
			IPAddress: report.Host.IPAddress,
			Type:      "endpoint",
			Location:  Location{Lat: report.Host.Lat, Lng: report.Host.Lng},
			Status:    "online",
			HostID:    report.Host.ID,
			HostIDs:   []string{report.Host.ID},
			FirstSeen: now,
			LastSeen:  now,
		}
		a.store.Nodes[report.Host.ID] = hostNode
		a.store.Unlock()
		a.hub.BroadcastNodeAdd(hostNode)
	} else {
		hostNode.LastSeen = now
		hostNode.Status = "online"
		a.store.Unlock()
	}

	wsConns := a.ingestConnections(report.Host.ID, report.Connections)
	a.hosts.UpdateNodeCount(report.Host.ID, len(wsConns))
	a.hub.BroadcastHostsUpdate(a.hosts.List())
	a.logHub.BroadcastLog("info", fmt.Sprintf("Ingested %d connections from agent %s", len(report.Connections), report.Host.Name))
}

func addUniqueHost(hosts []string, hostID string) []string {
	for _, h := range hosts {
		if h == hostID {
			return hosts
		}
	}
	return append(hosts, hostID)
}

func (a *AppContext) ingestConnections(hostID string, connections []Connection) []WSConnection {
	seenIPs := make(map[string]int)
	seenMeta := make(map[string]Connection)

	for _, conn := range connections {
		ip := conn.RemoteIP
		seenIPs[ip]++
		if prev, ok := seenMeta[ip]; !ok || (conn.LatencyMs > 0 && prev.LatencyMs == 0) {
			seenMeta[ip] = conn
		}

		a.store.Lock()
		node, exists := a.store.Nodes[ip]
		if exists {
			node.LastSeen = time.Now()
			wasOffline := node.Status != "online"
			node.Status = "online"
			node.HostIDs = addUniqueHost(node.HostIDs, hostID)
			if conn.Process != "" && node.Process == "" {
				node.Process = conn.Process
			}
			if conn.RemotePort > 0 {
				node.RemotePort = conn.RemotePort
			}
			var copyNode NetworkNode
			if wasOffline {
				copyNode = *node
			}
			a.store.Unlock()
			if wasOffline {
				a.hub.BroadcastNodeUpdate(&copyNode)
			}
			continue
		}
		a.store.Unlock()

		// New node - perform GeoIP lookup outside store lock
		discoveryMsg := fmt.Sprintf("Discovering new node: %s", ip)
		log.Println(discoveryMsg)
		a.logHub.BroadcastLog("info", discoveryMsg)

		geoInfo, err := LookupGeoIP(ip)
		if err != nil {
			errMsg := fmt.Sprintf("GeoIP lookup failed for %s: %v", ip, err)
			log.Println(errMsg)
			a.logHub.BroadcastLog("warn", errMsg)
			continue
		}

		nodeType := ClassifyNode(conn.RemotePort, geoInfo.ASN, geoInfo.Owner, geoInfo.Hostname)
		now := time.Now()
		newNode := &NetworkNode{
			ID:          ip,
			Name:        GetNodeName(geoInfo),
			IPAddress:   ip,
			Type:        nodeType,
			Location:    geoInfo.Location,
			Owner:       geoInfo.Owner,
			ASN:         geoInfo.ASN,
			Status:      "online",
			Connections: 1,
			Process:     conn.Process,
			Protocol:    conn.Protocol,
			RemotePort:  conn.RemotePort,
			HostID:      hostID,
			HostIDs:     []string{hostID},
			FirstSeen:   now,
			LastSeen:    now,
		}

		a.store.Lock()
		a.store.Nodes[ip] = newNode
		a.store.Unlock()

		nodeMsg := fmt.Sprintf("New node added: %s (%s) - %s", newNode.Name, newNode.IPAddress, newNode.Type)
		log.Println(nodeMsg)
		a.logHub.BroadcastLog("info", nodeMsg)
		a.hub.BroadcastNodeAdd(newNode)

		// Evaluate new-node / port alerts
		for _, alertEv := range a.alerts.EvaluateNode(newNode, "new") {
			a.hub.BroadcastAlert(alertEv)
		}

		// Background threat intelligence lookup if API keys are configured
		if a.threatIntel.IsConfigured() {
			go func(targetIP string) {
				report, threatEv := a.threatIntel.CheckIP(targetIP)
				if report.Score > 0 {
					a.store.Lock()
					if n, ok := a.store.Nodes[targetIP]; ok {
						n.ThreatScore = report.Score
						cp := *n
						a.store.Unlock()
						a.hub.BroadcastNodeUpdate(&cp)
					} else {
						a.store.Unlock()
					}
				}
				if threatEv != nil {
					a.hub.BroadcastThreatAdd(*threatEv)
					for _, alertEv := range a.alerts.EvaluateThreat(*threatEv) {
						a.hub.BroadcastAlert(alertEv)
					}
				}
			}(ip)
		}
	}

	wsConnections := make([]WSConnection, 0, len(seenIPs))
	var updatedNodes []*NetworkNode

	a.store.Lock()
	for ip, count := range seenIPs {
		if node, exists := a.store.Nodes[ip]; exists {
			meta := seenMeta[ip]
			changed := node.Connections != count
			node.Connections = count
			if meta.Bandwidth > 0 {
				if node.Metrics == nil {
					node.Metrics = &NetworkMetrics{}
				}
				node.Metrics.Bandwidth = meta.Bandwidth
				node.Metrics.Connections = count
				changed = true
			}
			if changed {
				copyNode := *node
				updatedNodes = append(updatedNodes, &copyNode)
			}
			wsConnections = append(wsConnections, WSConnection{
				From:      hostID,
				To:        ip,
				Type:      ClassifyConnectionType(meta.RemotePort),
				Latency:   meta.LatencyMs,
				Bandwidth: meta.Bandwidth,
			})
		}
	}
	a.store.Unlock()

	for _, node := range updatedNodes {
		a.hub.BroadcastNodeUpdate(node)
		for _, alertEv := range a.alerts.EvaluateNode(node, "update") {
			a.hub.BroadcastAlert(alertEv)
		}
	}

	return wsConnections
}

func (a *AppContext) pruneStaleNodes() {
	var updatedNodes []*NetworkNode
	var removedIDs []string
	var logWarnings []string

	now := time.Now()
	a.store.Lock()
	for id, node := range a.store.Nodes {
		if id == a.cfg.HostID || node.HostID == id {
			continue
		}
		if now.Sub(node.LastSeen) > 30*time.Second {
			if node.Status != "offline" {
				node.Status = "offline"
				node.Connections = 0
				copyNode := *node
				updatedNodes = append(updatedNodes, &copyNode)
				logWarnings = append(logWarnings, fmt.Sprintf("Node marked offline: %s (%s)", node.Name, node.IPAddress))
			}
			if now.Sub(node.LastSeen) > 5*time.Minute {
				delete(a.store.Nodes, id)
				removedIDs = append(removedIDs, id)
				logWarnings = append(logWarnings, fmt.Sprintf("Node removed: %s (%s)", node.Name, node.IPAddress))
			}
		}
	}
	a.store.Unlock()

	for _, msg := range logWarnings {
		log.Println(msg)
		a.logHub.BroadcastLog("warn", msg)
	}
	for _, node := range updatedNodes {
		a.hub.BroadcastNodeUpdate(node)
		for _, alertEv := range a.alerts.EvaluateNode(node, "offline") {
			a.hub.BroadcastAlert(alertEv)
		}
	}
	for _, id := range removedIDs {
		a.hub.BroadcastNodeRemove(id)
	}
}
