package main

import (
	"sync"
	"testing"
	"time"
)

func TestParseSSOutput(t *testing.T) {
	sample := `Netid State  Recv-Q Send-Q Local Address:Port      Peer Address:Port       Process
tcp   LISTEN 0      128    0.0.0.0:22              0.0.0.0:*               users:(("sshd",pid=900,fd=3))
tcp   ESTAB  0      0      192.168.1.50:48210      142.250.80.46:443       users:(("firefox",pid=2100,fd=72))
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
