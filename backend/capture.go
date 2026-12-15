package main

import (
	"bufio"
	"fmt"
	"net"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
)

var processNameRegex = regexp.MustCompile(`"([^"]+)"`)

// CaptureConnections captures active TCP/UDP network connections using ss (with TCP_INFO telemetry)
func CaptureConnections() ([]Connection, error) {
	// Prefer ss -tinup (TCP + UDP + process names + TCP_INFO RTT/bandwidth), with graceful fallbacks
	candidates := [][]string{
		{"-tinup"},
		{"-tanup"},
		{"-tanu"},
		{"-tan"},
	}

	var output []byte
	var lastErr error
	for _, args := range candidates {
		out, err := exec.Command("ss", args...).Output()
		if err == nil {
			output = out
			lastErr = nil
			break
		}
		lastErr = err
	}
	if lastErr != nil {
		return nil, fmt.Errorf("ss command failed: %w", lastErr)
	}

	return parseSSOutput(string(output)), nil
}

// parseSSOutput parses full ss command output (including indented TCP_INFO detail lines from -i)
func parseSSOutput(output string) []Connection {
	connections := []Connection{}
	scanner := bufio.NewScanner(strings.NewReader(output))
	var lastIncludedIdx = -1

	for scanner.Scan() {
		line := scanner.Text()

		// Indented TCP_INFO detail line from `ss -i` attaches to the previous socket line
		if (strings.HasPrefix(line, "\t") || strings.HasPrefix(line, " ")) && lastIncludedIdx >= 0 {
			lat, bw, retrans := parseTCPInfoLine(line)
			if lat > 0 {
				connections[lastIncludedIdx].LatencyMs = lat
			}
			if bw > 0 {
				connections[lastIncludedIdx].Bandwidth = bw
			}
			if retrans > 0 {
				connections[lastIncludedIdx].Retrans = retrans
			}
			continue
		}

		// Reset detail target on every new top-level line
		lastIncludedIdx = -1

		// Skip header line
		if strings.Contains(line, "State") && strings.Contains(line, "Recv-Q") {
			continue
		}

		// Skip lines without addresses
		if !strings.Contains(line, ":") {
			continue
		}

		conn := parseNetstatLine(line)
		if conn != nil && shouldInclude(conn) {
			connections = append(connections, *conn)
			lastIncludedIdx = len(connections) - 1
		}
	}

	return connections
}

// parseNetstatLine parses an ss (socket statistics) output line.
// Supports both `ss -tan` (5+ cols starting with State) and `ss -tanup` (6+ cols starting with Netid).
func parseNetstatLine(line string) *Connection {
	fields := strings.Fields(line)
	if len(fields) < 5 {
		return nil
	}

	protocol := "tcp"
	offset := 0
	firstLower := strings.ToLower(fields[0])
	if firstLower == "tcp" || firstLower == "udp" || firstLower == "tcp6" || firstLower == "udp6" {
		protocol = strings.TrimSuffix(firstLower, "6")
		offset = 1
		if len(fields) < 6 {
			return nil
		}
	}

	// Columns after optional Netid:
	// State Recv-Q Send-Q Local-Address:Port Peer-Address:Port [Process...]
	state := fields[offset]
	localAddr := fields[offset+3]
	remoteAddr := fields[offset+4]

	if localAddr == "" || remoteAddr == "" {
		return nil
	}

	localIP, localPort := parseAddress(localAddr)
	remoteIP, remotePort := parseAddress(remoteAddr)

	if localIP == "" || remoteIP == "" {
		return nil
	}

	process := ""
	if len(fields) > offset+5 {
		process = parseProcessName(strings.Join(fields[offset+5:], " "))
	}

	return &Connection{
		Protocol:   protocol,
		LocalIP:    localIP,
		LocalPort:  localPort,
		RemoteIP:   remoteIP,
		RemotePort: remotePort,
		State:      state,
		Process:    process,
	}
}

// parseProcessName extracts the process name from ss's users:(("chrome",pid=123,fd=4)) field.
func parseProcessName(raw string) string {
	matches := processNameRegex.FindStringSubmatch(raw)
	if len(matches) >= 2 {
		return matches[1]
	}
	return ""
}

// parseAddress splits IP:port or IP.port (handling IPv6 brackets and zone/interface suffixes)
func parseAddress(addr string) (string, int) {
	// Strip IPv4-mapped IPv6 prefix or interface suffix inside brackets if present
	if strings.HasPrefix(addr, "[") {
		closeBracket := strings.Index(addr, "]")
		if closeBracket > 0 {
			ip := stripZone(addr[1:closeBracket])
			portStr := strings.TrimPrefix(addr[closeBracket+1:], ":")
			port, _ := strconv.Atoi(portStr)
			return normalizeIP(ip), port
		}
	}

	// Handle IPv4/IPv6 ip:port
	lastColon := strings.LastIndex(addr, ":")
	if lastColon > 0 {
		ip := stripZone(addr[:lastColon])
		portStr := addr[lastColon+1:]
		port, _ := strconv.Atoi(portStr)
		return normalizeIP(ip), port
	}

	// Handle IPv4 ip.port (some netstat formats)
	lastDot := strings.LastIndex(addr, ".")
	if lastDot > 0 && strings.Count(addr[:lastDot], ".") == 3 {
		ip := addr[:lastDot]
		portStr := addr[lastDot+1:]
		port, _ := strconv.Atoi(portStr)
		return ip, port
	}

	return "", 0
}

func stripZone(ip string) string {
	if idx := strings.Index(ip, "%"); idx >= 0 {
		return ip[:idx]
	}
	return ip
}

func normalizeIP(ip string) string {
	if strings.HasPrefix(strings.ToLower(ip), "::ffff:") {
		return ip[len("::ffff:"):]
	}
	return ip
}

// shouldInclude filters out local/private/listening connections
func shouldInclude(conn *Connection) bool {
	// Skip localhost
	if conn.RemoteIP == "127.0.0.1" || conn.RemoteIP == "::1" || conn.RemoteIP == "localhost" {
		return false
	}

	// Skip if remote IP is empty or wildcard
	if conn.RemoteIP == "" || conn.RemoteIP == "0.0.0.0" || conn.RemoteIP == "*" || conn.RemoteIP == "::" {
		return false
	}

	// Skip private IP ranges
	ip := net.ParseIP(conn.RemoteIP)
	if ip == nil {
		return false
	}

	if isPrivateIP(ip) {
		return false
	}

	// Skip listening or unconnected sockets
	stateUpper := strings.ToUpper(conn.State)
	if strings.Contains(stateUpper, "LISTEN") || stateUpper == "UNCONN" {
		return false
	}

	return true
}

// isPrivateIP checks if IP is in private, loopback, link-local, or CGNAT range
func isPrivateIP(ip net.IP) bool {
	if ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsPrivate() || ip.IsUnspecified() {
		return true
	}

	// Also check CGNAT 100.64.0.0/10
	_, cgnat, _ := net.ParseCIDR("100.64.0.0/10")
	return cgnat != nil && cgnat.Contains(ip)
}
