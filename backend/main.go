package main

import (
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"
)

type Config struct {
	Port         string
	ScanInterval time.Duration
	LocalName    string
	LocalIP      string
	LocalLat     float64
	LocalLng     float64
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

	localName := os.Getenv("LOCAL_NAME")
	if localName == "" {
		if host, err := os.Hostname(); err == nil && host != "" {
			localName = fmt.Sprintf("Local Host (%s)", host)
		} else {
			localName = "Local Machine"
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
			// Fallback to geographic center of contiguous US
			lat = 39.8283
			lng = -98.5795
		}
	}

	return Config{
		Port:         port,
		ScanInterval: time.Duration(scanSeconds) * time.Second,
		LocalName:    localName,
		LocalIP:      localIP,
		LocalLat:     lat,
		LocalLng:     lng,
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

func main() {
	cfg := loadConfig()

	// Initialize WebSocket hub, log hub, and node store
	hub := NewWSHub()
	logHub := NewLogHub()
	store := NewNodeStore()

	// Create local node
	localNode := &NetworkNode{
		ID:          "local",
		Name:        cfg.LocalName,
		IPAddress:   cfg.LocalIP,
		Type:        "endpoint",
		Location:    Location{Lat: cfg.LocalLat, Lng: cfg.LocalLng},
		Status:      "online",
		Connections: 0,
		FirstSeen:   time.Now(),
		LastSeen:    time.Now(),
	}
	store.Lock()
	store.Nodes["local"] = localNode
	store.Unlock()

	// Start WebSocket hubs in background
	go hub.Run()
	go logHub.Run()

	// Start monitoring loop in background
	go monitorConnections(hub, logHub, store, cfg.ScanInterval)

	// Set up HTTP routes
	http.HandleFunc("/ws", HandleWebSocket(hub, store))
	http.HandleFunc("/logs", HandleLogStream(logHub))
	http.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("OK"))
	})

	addr := ":" + cfg.Port
	// Start HTTP server
	log.Printf("NetOps backend starting on %s", addr)
	log.Printf("WebSocket endpoint: ws://localhost%s/ws", addr)
	log.Printf("Log stream endpoint: ws://localhost%s/logs", addr)
	logHub.BroadcastLog("info", fmt.Sprintf("NetOps backend started on %s", addr))
	if err := http.ListenAndServe(addr, nil); err != nil {
		log.Fatal("Server failed to start:", err)
	}
}

// monitorConnections periodically scans network connections
func monitorConnections(hub *WSHub, logHub *LogHub, store *NodeStore, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	startMsg := fmt.Sprintf("Network monitoring started (scanning every %s)", interval)
	log.Println(startMsg)
	logHub.BroadcastLog("info", startMsg)

	for range ticker.C {
		connections, err := CaptureConnections()
		if err != nil {
			errMsg := fmt.Sprintf("Failed to capture connections: %v", err)
			log.Println(errMsg)
			logHub.BroadcastLog("error", errMsg)
			continue
		}

		statusMsg := fmt.Sprintf("Found %d active connections", len(connections))
		log.Println(statusMsg)
		logHub.BroadcastLog("info", statusMsg)

		// Track which IPs we've seen this scan, their connection counts, and representative port
		seenIPs := make(map[string]int)
		seenPorts := make(map[string]int)

		// Process each connection
		for _, conn := range connections {
			ip := conn.RemoteIP
			seenIPs[ip]++
			if _, ok := seenPorts[ip]; !ok {
				seenPorts[ip] = conn.RemotePort
			}

			// Check if we already have this node
			store.Lock()
			node, exists := store.Nodes[ip]
			if exists {
				node.LastSeen = time.Now()
				wasOffline := node.Status != "online"
				node.Status = "online"
				if conn.Process != "" && node.Process == "" {
					node.Process = conn.Process
				}
				var copyNode NetworkNode
				if wasOffline {
					copyNode = *node
				}
				store.Unlock()
				if wasOffline {
					hub.BroadcastNodeUpdate(&copyNode)
				}
				continue
			}
			store.Unlock()

			// New node - perform GeoIP lookup outside store lock
			discoveryMsg := fmt.Sprintf("Discovering new node: %s", ip)
			log.Println(discoveryMsg)
			logHub.BroadcastLog("info", discoveryMsg)

			geoInfo, err := LookupGeoIP(ip)
			if err != nil {
				errMsg := fmt.Sprintf("GeoIP lookup failed for %s: %v", ip, err)
				log.Println(errMsg)
				logHub.BroadcastLog("warn", errMsg)
				continue
			}

			// Classify node type
			nodeType := ClassifyNode(conn.RemotePort, geoInfo.ASN, geoInfo.Owner, geoInfo.Hostname)

			// Create new node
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
				FirstSeen:   now,
				LastSeen:    now,
			}

			store.Lock()
			store.Nodes[ip] = newNode
			store.Unlock()

			// Broadcast to clients
			nodeMsg := fmt.Sprintf("New node added: %s (%s) - %s", newNode.Name, newNode.IPAddress, newNode.Type)
			log.Println(nodeMsg)
			logHub.BroadcastLog("info", nodeMsg)
			hub.BroadcastNodeAdd(newNode)
		}

		// Update connection counts, build connection list, and prune stale nodes
		wsConnections := make([]WSConnection, 0, len(seenIPs))
		var updatedNodes []*NetworkNode
		var removedIDs []string
		var logWarnings []string

		now := time.Now()
		store.Lock()
		for ip, count := range seenIPs {
			if node, exists := store.Nodes[ip]; exists {
				if node.Connections != count {
					node.Connections = count
					copyNode := *node
					updatedNodes = append(updatedNodes, &copyNode)
				}
				wsConnections = append(wsConnections, WSConnection{
					From: "local",
					To:   ip,
					Type: ClassifyConnectionType(seenPorts[ip]),
				})
			}
		}

		for ip, node := range store.Nodes {
			if ip == "local" {
				continue
			}
			if _, seen := seenIPs[ip]; !seen {
				// If not seen for 30 seconds, mark as offline
				if now.Sub(node.LastSeen) > 30*time.Second {
					if node.Status != "offline" {
						node.Status = "offline"
						node.Connections = 0
						copyNode := *node
						updatedNodes = append(updatedNodes, &copyNode)
						logWarnings = append(logWarnings, fmt.Sprintf("Node marked offline: %s (%s)", node.Name, node.IPAddress))
					}

					// If offline for 5 minutes, remove it
					if now.Sub(node.LastSeen) > 5*time.Minute {
						delete(store.Nodes, ip)
						removedIDs = append(removedIDs, ip)
						logWarnings = append(logWarnings, fmt.Sprintf("Node removed: %s (%s)", node.Name, node.IPAddress))
					}
				}
			}
		}
		store.Unlock()

		for _, msg := range logWarnings {
			log.Println(msg)
			logHub.BroadcastLog("warn", msg)
		}
		for _, node := range updatedNodes {
			hub.BroadcastNodeUpdate(node)
		}
		for _, id := range removedIDs {
			hub.BroadcastNodeRemove(id)
		}

		// Broadcast updated connection topology
		hub.BroadcastConnectionUpdate(wsConnections)
	}
}
