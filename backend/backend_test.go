package main

import (
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func TestParseSSOutputWithTCPInfo(t *testing.T) {
	sample := `Netid State  Recv-Q Send-Q Local Address:Port      Peer Address:Port       Process
tcp   LISTEN 0      128    0.0.0.0:22              0.0.0.0:*               users:(("sshd",pid=900,fd=3))
tcp   ESTAB  0      0      192.168.1.50:48210      142.250.80.46:443       users:(("firefox",pid=2100,fd=72))
	 cubic wscale:7,7 rto:216 rtt:14.25/3.1 ato:40 mss:1448 pmtu:1500 cwnd:10 send 8.15Mbps retrans:0/2
tcp   ESTAB  0      0      192.168.1.50:51120      10.0.0.5:5432           users:(("psql",pid=3100,fd=4))
tcp   ESTAB  0      0      [::ffff:192.168.1.50]:55100 [::ffff:1.1.1.1]:22 users:(("ssh",pid=4200,fd=3))
udp   UNCONN 0      0      0.0.0.0:5353            0.0.0.0:*
udp   ESTAB  0      0      192.168.1.50:40001      8.8.8.8:443             users:(("chrome",pid=1500,fd=99))
`
	conns := parseSSOutput(sample)
	if len(conns) != 3 {
		t.Fatalf("expected 3 filtered connections, got %d: %+v", len(conns), conns)
	}

	if conns[0].RemoteIP != "142.250.80.46" || conns[0].RemotePort != 443 || conns[0].Process != "firefox" || conns[0].Protocol != "tcp" {
		t.Errorf("unexpected first connection: %+v", conns[0])
	}
	if conns[0].LatencyMs != 14.3 || conns[0].Bandwidth != 8.15 || conns[0].Retrans != 2 {
		t.Errorf("expected TCP_INFO stats (14.3ms, 8.15Mbps, 2 retrans), got (%v, %v, %d)",
			conns[0].LatencyMs, conns[0].Bandwidth, conns[0].Retrans)
	}
	if conns[1].RemoteIP != "1.1.1.1" || conns[1].RemotePort != 22 || conns[1].Process != "ssh" {
		t.Errorf("unexpected second connection: %+v", conns[1])
	}
	if conns[2].RemoteIP != "8.8.8.8" || conns[2].Protocol != "udp" || conns[2].Process != "chrome" {
		t.Errorf("unexpected third connection: %+v", conns[2])
	}
}

func TestParseLegacySSFormat(t *testing.T) {
	line := "ESTAB 0 0 192.168.1.192:37518 34.107.243.93:443"
	conn := parseNetstatLine(line)
	if conn == nil {
		t.Fatal("expected parsed connection, got nil")
	}
	if conn.RemoteIP != "34.107.243.93" || conn.RemotePort != 443 || conn.Protocol != "tcp" {
		t.Errorf("unexpected connection: %+v", conn)
	}
}

func TestClassifyNodeAndConnectionType(t *testing.T) {
	if got := ClassifyNode(443, "AS13335", "Cloudflare, Inc.", "one.one.one.one"); got != "load-balancer" {
		t.Errorf("expected load-balancer for Cloudflare, got %s", got)
	}
	if got := ClassifyNode(22, "AS1234", "Some ISP", "host.example.com"); got != "firewall" {
		t.Errorf("expected firewall for port 22, got %s", got)
	}
	if got := ClassifyConnectionType(22); got != "ssh" {
		t.Errorf("expected ssh for port 22, got %s", got)
	}
	if got := ClassifyConnectionType(5432); got != "database" {
		t.Errorf("expected database for port 5432, got %s", got)
	}
	if got := ClassifyConnectionType(51820); got != "vpn" {
		t.Errorf("expected vpn for port 51820, got %s", got)
	}
}

func TestNodeStoreConcurrency(t *testing.T) {
	store := NewNodeStore()
	var wg sync.WaitGroup

	for i := 0; i < 10; i++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			for j := 0; j < 50; j++ {
				store.Lock()
				store.Nodes["1.1.1.1"] = &NetworkNode{
					ID:        "1.1.1.1",
					IPAddress: "1.1.1.1",
					Status:    "online",
					LastSeen:  time.Now(),
				}
				store.Unlock()
			}
		}()
		go func() {
			defer wg.Done()
			for j := 0; j < 50; j++ {
				_ = store.Snapshot()
			}
		}()
	}

	wg.Wait()
	if snap := store.Snapshot(); len(snap) != 1 {
		t.Fatalf("expected 1 node in snapshot, got %d", len(snap))
	}
}

func TestParseGeoIPFields(t *testing.T) {
	info := &GeoIPInfo{
		IP:      "8.8.8.8",
		City:    "Mountain View",
		Region:  "California",
		Country: "US",
		Loc:     "37.4056,-122.0775",
		Org:     "AS15169 Google LLC",
	}
	parseGeoIPFields(info)

	if info.ASN != "AS15169" || info.Owner != "Google LLC" {
		t.Errorf("unexpected ASN/Owner: %q / %q", info.ASN, info.Owner)
	}
	if info.Location.Lat != 37.4056 || info.Location.Lng != -122.0775 {
		t.Errorf("unexpected location: %+v", info.Location)
	}
	if name := GetNodeName(info); name != "Mountain View, California, US" {
		t.Errorf("unexpected node name: %q", name)
	}
}

func TestAlertEngineRulesAndAck(t *testing.T) {
	engine := NewAlertEngine()
	custom := engine.AddRule(AlertRule{
		Name:     "SSH Watch",
		Enabled:  true,
		Metric:   "port_match",
		Value:    "22",
		Severity: "high",
	})

	node := &NetworkNode{
		ID:          "203.0.113.10",
		Name:        "bastion.example.com",
		IPAddress:   "203.0.113.10",
		Connections: 25,
		RemotePort:  22,
	}

	events := engine.EvaluateNode(node, "new")
	if len(events) < 2 {
		t.Fatalf("expected at least 2 triggered alerts (high conns + port 22), got %d", len(events))
	}

	// Second evaluation immediately should be suppressed by cooldown
	if dup := engine.EvaluateNode(node, "update"); len(dup) != 0 {
		t.Errorf("expected cooldown suppression, got %d duplicate alerts", len(dup))
	}

	if !engine.Acknowledge(events[0].ID) {
		t.Errorf("expected acknowledge to succeed")
	}
	if !engine.DeleteRule(custom.ID) {
		t.Errorf("expected delete rule to succeed")
	}
}

func TestThreatIntelUnconfiguredAndScoring(t *testing.T) {
	svc := NewThreatIntelService()
	report, ev := svc.CheckIP("1.1.1.1")
	if ev != nil {
		t.Errorf("expected no threat event when unconfigured, got %+v", ev)
	}
	if report.Configured {
		t.Errorf("expected Configured=false without API keys")
	}
	if scoreToSeverity(80) != "critical" || scoreToSeverity(55) != "high" || scoreToSeverity(30) != "medium" || scoreToSeverity(5) != "low" {
		t.Errorf("unexpected severity mapping")
	}
}

func TestHistoryStorePersistence(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "history.jsonl")

	hs := NewHistoryStore(path, 3)
	for i := 0; i < 5; i++ {
		hs.Record(
			[]*NetworkNode{{ID: "local", Name: "Local"}},
			[]WSConnection{{From: "local", To: "1.1.1.1", Type: "https"}},
			nil,
		)
	}

	if got := len(hs.List(10)); got != 3 {
		t.Fatalf("expected history capped at 3, got %d", got)
	}

	// Reload from disk into a fresh store
	reloaded := NewHistoryStore(path, 10)
	if got := len(reloaded.List(10)); got != 3 {
		t.Fatalf("expected 3 snapshots reloaded from disk, got %d", got)
	}
}

func TestHostRegistry(t *testing.T) {
	reg := NewHostRegistry()
	reg.Upsert(HostInfo{ID: "local", Name: "Hub", IPAddress: "10.0.0.1"})
	reg.Upsert(HostInfo{ID: "agent-1", Name: "Worker-1", IPAddress: "10.0.0.2"})
	reg.UpdateNodeCount("agent-1", 7)

	hosts := reg.List()
	if len(hosts) != 2 {
		t.Fatalf("expected 2 hosts, got %d", len(hosts))
	}
}

func TestParseLazyTunnelConfig(t *testing.T) {
	yamlCfg := `tunnels:
  - name: prod-db
    ssh_host: bastion.example.com
    ssh_port: 2222
    local_port: 5432
    remote_host: db.internal
    remote_port: 5432
`
	tunnels, err := ParseLazyTunnelConfig(yamlCfg)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(tunnels) != 1 || tunnels[0].Name != "prod-db" || tunnels[0].SSHPort != 2222 || tunnels[0].RemotePort != 5432 {
		t.Fatalf("unexpected parsed tunnels: %+v", tunnels)
	}
}

func TestReadProcNetDev(t *testing.T) {
	dir := t.TempDir()
	fakeProc := filepath.Join(dir, "dev")
	content := `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 10000 100 0 0 0 0 0 0 10000 100 0 0 0 0 0 0
  eth0: 500000 500 0 0 0 0 0 0 250000 300 0 0 0 0 0 0
`
	if err := os.WriteFile(fakeProc, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	rx, tx := readProcNetDev(fakeProc)
	if rx != 500000 || tx != 250000 {
		t.Errorf("expected rx=500000 tx=250000 (excluding lo), got rx=%d tx=%d", rx, tx)
	}
}
