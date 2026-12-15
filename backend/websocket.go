package main

import (
	"log"
	"net/http"
	"sync"

	"github.com/gorilla/websocket"
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		return true // Allow all origins for development
	},
}

// WSHub manages WebSocket connections
type WSHub struct {
	clients    map[*websocket.Conn]bool
	broadcast  chan WSMessage
	register   chan *websocket.Conn
	unregister chan *websocket.Conn
	mu         sync.RWMutex
}

func NewWSHub() *WSHub {
	return &WSHub{
		clients:    make(map[*websocket.Conn]bool),
		broadcast:  make(chan WSMessage, 256),
		register:   make(chan *websocket.Conn),
		unregister: make(chan *websocket.Conn),
	}
}

// Run starts the WebSocket hub
func (h *WSHub) Run() {
	for {
		select {
		case client := <-h.register:
			h.mu.Lock()
			h.clients[client] = true
			count := len(h.clients)
			h.mu.Unlock()
			log.Printf("Client connected. Total clients: %d", count)

		case client := <-h.unregister:
			h.mu.Lock()
			if _, ok := h.clients[client]; ok {
				delete(h.clients, client)
				client.Close()
			}
			count := len(h.clients)
			h.mu.Unlock()
			log.Printf("Client disconnected. Total clients: %d", count)

		case message := <-h.broadcast:
			h.mu.Lock()
			for client := range h.clients {
				if err := client.WriteJSON(message); err != nil {
					log.Printf("Error sending to client: %v", err)
					client.Close()
					delete(h.clients, client)
				}
			}
			h.mu.Unlock()
		}
	}
}

// BroadcastNodeAdd sends node_add message
func (h *WSHub) BroadcastNodeAdd(node *NetworkNode) {
	copyNode := *node
	select {
	case h.broadcast <- WSMessage{
		Type: "node_add",
		Node: &copyNode,
	}:
	default:
		log.Println("Warning: WebSocket broadcast channel full, dropping node_add")
	}
}

// BroadcastNodeUpdate sends node_update message
func (h *WSHub) BroadcastNodeUpdate(node *NetworkNode) {
	copyNode := *node
	select {
	case h.broadcast <- WSMessage{
		Type: "node_update",
		Node: &copyNode,
	}:
	default:
		log.Println("Warning: WebSocket broadcast channel full, dropping node_update")
	}
}

// BroadcastNodeRemove sends node_remove message
func (h *WSHub) BroadcastNodeRemove(id string) {
	select {
	case h.broadcast <- WSMessage{
		Type: "node_remove",
		ID:   id,
	}:
	default:
		log.Println("Warning: WebSocket broadcast channel full, dropping node_remove")
	}
}

// BroadcastConnectionUpdate sends connection update message
func (h *WSHub) BroadcastConnectionUpdate(connections []WSConnection) {
	select {
	case h.broadcast <- WSMessage{
		Type:        "connections_update",
		Connections: connections,
	}:
	default:
		log.Println("Warning: WebSocket broadcast channel full, dropping connections_update")
	}
}

// BroadcastThreatAdd sends a threat_add message
func (h *WSHub) BroadcastThreatAdd(threat ThreatEvent) {
	t := threat
	select {
	case h.broadcast <- WSMessage{
		Type:   "threat_add",
		Threat: &t,
	}:
	default:
	}
}

// BroadcastAlert sends an alert_triggered message
func (h *WSHub) BroadcastAlert(alert AlertEvent) {
	a := alert
	select {
	case h.broadcast <- WSMessage{
		Type:  "alert_triggered",
		Alert: &a,
	}:
	default:
	}
}

// BroadcastHostsUpdate sends hosts_update message
func (h *WSHub) BroadcastHostsUpdate(hosts []HostInfo) {
	select {
	case h.broadcast <- WSMessage{
		Type:  "hosts_update",
		Hosts: hosts,
	}:
	default:
	}
}

// BroadcastPacketStats sends packet_stats message
func (h *WSHub) BroadcastPacketStats(stats PacketStats) {
	s := stats
	select {
	case h.broadcast <- WSMessage{
		Type:        "packet_stats",
		PacketStats: &s,
	}:
	default:
	}
}

// LogHub manages log streaming WebSocket connections
type LogHub struct {
	clients    map[*websocket.Conn]bool
	broadcast  chan LogMessage
	register   chan *websocket.Conn
	unregister chan *websocket.Conn
	mu         sync.RWMutex
}

func NewLogHub() *LogHub {
	return &LogHub{
		clients:    make(map[*websocket.Conn]bool),
		broadcast:  make(chan LogMessage, 256),
		register:   make(chan *websocket.Conn),
		unregister: make(chan *websocket.Conn),
	}
}

// Run starts the log hub
func (h *LogHub) Run() {
	for {
		select {
		case client := <-h.register:
			h.mu.Lock()
			h.clients[client] = true
			count := len(h.clients)
			h.mu.Unlock()
			log.Printf("Log client connected. Total log clients: %d", count)

		case client := <-h.unregister:
			h.mu.Lock()
			if _, ok := h.clients[client]; ok {
				delete(h.clients, client)
				client.Close()
			}
			count := len(h.clients)
			h.mu.Unlock()
			log.Printf("Log client disconnected. Total log clients: %d", count)

		case message := <-h.broadcast:
			h.mu.Lock()
			for client := range h.clients {
				if err := client.WriteJSON(message); err != nil {
					log.Printf("Error sending log to client: %v", err)
					client.Close()
					delete(h.clients, client)
				}
			}
			h.mu.Unlock()
		}
	}
}

// BroadcastLog sends a log message to all connected clients without blocking
func (h *LogHub) BroadcastLog(level, message string) {
	select {
	case h.broadcast <- LogMessage{
		Level:   level,
		Message: message,
	}:
	default:
		// Drop log entry if buffer is full so monitoring loop never blocks
	}
}

// HandleLogStream handles WebSocket connections for log streaming
func HandleLogStream(logHub *LogHub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			log.Printf("Log WebSocket upgrade failed: %v", err)
			return
		}

		// Send welcome message before registering so hub.Run() is the sole writer afterward
		welcomeMsg := LogMessage{
			Level:   "info",
			Message: "Connected to NetOps backend terminal stream",
		}
		if err := conn.WriteJSON(welcomeMsg); err != nil {
			log.Printf("Error sending welcome message: %v", err)
			conn.Close()
			return
		}

		// Register new client
		logHub.register <- conn

		// Keep connection alive and handle close
		go func() {
			defer func() {
				logHub.unregister <- conn
			}()

			for {
				_, _, err := conn.ReadMessage()
				if err != nil {
					break
				}
			}
		}()
	}
}

// HandleWebSocket handles WebSocket connections
func HandleWebSocket(
	hub *WSHub,
	store *NodeStore,
	threatIntel *ThreatIntelService,
	hosts *HostRegistry,
	packets *PacketTelemetry,
) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			log.Printf("WebSocket upgrade failed: %v", err)
			return
		}

		// Send initial state before registering so hub.Run() is the sole writer afterward
		latestStats := packets.Latest()
		initialState := WSMessage{
			Type:        "initial_state",
			Nodes:       store.Snapshot(),
			Threats:     threatIntel.ListThreats(),
			Hosts:       hosts.List(),
			PacketStats: &latestStats,
		}

		if err := conn.WriteJSON(initialState); err != nil {
			log.Printf("Error sending initial state: %v", err)
			conn.Close()
			return
		}

		// Register new client
		hub.register <- conn

		// Keep connection alive and handle close
		go func() {
			defer func() {
				hub.unregister <- conn
			}()

			for {
				_, _, err := conn.ReadMessage()
				if err != nil {
					break
				}
			}
		}()
	}
}
