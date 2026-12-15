package main

import (
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// LoadLazyTunnels reads LazyTunnel JSON or YAML configuration and probes tunnel endpoints
func LoadLazyTunnels(configPath string) ([]LazyTunnelInfo, error) {
	if configPath == "" {
		home, _ := os.UserHomeDir()
		candidates := []string{
			filepath.Join(home, ".config", "lazytunnel", "config.yaml"),
			filepath.Join(home, ".config", "lazytunnel", "config.yml"),
			filepath.Join(home, ".config", "lazytunnel", "config.json"),
		}
		for _, c := range candidates {
			if _, err := os.Stat(c); err == nil {
				configPath = c
				break
			}
		}
	}

	if configPath == "" {
		return []LazyTunnelInfo{}, nil
	}

	raw, err := os.ReadFile(configPath)
	if err != nil {
		return nil, err
	}

	tunnels, err := ParseLazyTunnelConfig(string(raw))
	if err != nil {
		return nil, err
	}

	// Probe each tunnel's local port (or SSH host if local port isn't open)
	for i := range tunnels {
		status, latency := probeTunnel(tunnels[i])
		tunnels[i].Status = status
		tunnels[i].LatencyMs = latency
	}

	return tunnels, nil
}

// ParseLazyTunnelConfig parses JSON or simple YAML LazyTunnel configs
func ParseLazyTunnelConfig(raw string) ([]LazyTunnelInfo, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return []LazyTunnelInfo{}, nil
	}

	if strings.HasPrefix(trimmed, "[") || strings.HasPrefix(trimmed, "{") {
		var list []LazyTunnelInfo
		if strings.HasPrefix(trimmed, "[") {
			if err := json.Unmarshal([]byte(trimmed), &list); err != nil {
				return nil, err
			}
		} else {
			var wrapper struct {
				Tunnels []LazyTunnelInfo `json:"tunnels"`
			}
			if err := json.Unmarshal([]byte(trimmed), &wrapper); err != nil {
				return nil, err
			}
			list = wrapper.Tunnels
		}
		for i := range list {
			if list[i].SSHPort == 0 {
				list[i].SSHPort = 22
			}
			if list[i].Status == "" {
				list[i].Status = "offline"
			}
		}
		return list, nil
	}

	// Simple YAML parser for LazyTunnel lists
	var tunnels []LazyTunnelInfo
	var current *LazyTunnelInfo

	flush := func() {
		if current != nil && (current.Name != "" || current.SSHHost != "") {
			if current.SSHPort == 0 {
				current.SSHPort = 22
			}
			if current.Status == "" {
				current.Status = "offline"
			}
			tunnels = append(tunnels, *current)
		}
	}

	for _, line := range strings.Split(trimmed, "\n") {
		l := strings.TrimSpace(line)
		if l == "" || strings.HasPrefix(l, "#") {
			continue
		}
		if strings.HasPrefix(l, "- ") {
			flush()
			current = &LazyTunnelInfo{}
			rest := strings.TrimSpace(strings.TrimPrefix(l, "- "))
			applyTunnelKV(current, rest)
		} else if current != nil && strings.Contains(l, ":") {
			applyTunnelKV(current, l)
		}
	}
	flush()

	return tunnels, nil
}

func applyTunnelKV(t *LazyTunnelInfo, line string) {
	parts := strings.SplitN(line, ":", 2)
	if len(parts) != 2 {
		return
	}
	key := strings.TrimSpace(parts[0])
	val := strings.Trim(strings.TrimSpace(parts[1]), `"'`)
	switch key {
	case "name":
		t.Name = val
	case "ssh_host", "sshHost", "host":
		t.SSHHost = val
	case "ssh_port", "sshPort":
		if p, err := strconv.Atoi(val); err == nil {
			t.SSHPort = p
		}
	case "local_port", "localPort":
		if p, err := strconv.Atoi(val); err == nil {
			t.LocalPort = p
		}
	case "remote_host", "remoteHost":
		t.RemoteHost = val
	case "remote_port", "remotePort":
		if p, err := strconv.Atoi(val); err == nil {
			t.RemotePort = p
		}
	}
}

func probeTunnel(t LazyTunnelInfo) (string, int64) {
	if t.LocalPort > 0 {
		start := time.Now()
		conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", t.LocalPort), 400*time.Millisecond)
		if err == nil {
			conn.Close()
			return "online", time.Since(start).Milliseconds()
		}
	}
	if t.SSHHost != "" && t.SSHPort > 0 {
		start := time.Now()
		conn, err := net.DialTimeout("tcp", net.JoinHostPort(t.SSHHost, strconv.Itoa(t.SSHPort)), 600*time.Millisecond)
		if err == nil {
			conn.Close()
			return "online", time.Since(start).Milliseconds()
		}
	}
	return "offline", 0
}
