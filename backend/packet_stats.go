package main

import (
	"bufio"
	"math"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	rttRegex     = regexp.MustCompile(`rtt:([0-9.]+)/`)
	sendRateRe   = regexp.MustCompile(`(?:send|delivery_rate)\s+([0-9.]+)([KMG]?bps)`)
	retransRegex = regexp.MustCompile(`retrans:\d+/(\d+)`)
)

// PacketTelemetry tracks host throughput (/proc/net/dev) and TCP_INFO flow stats
type PacketTelemetry struct {
	mu          sync.RWMutex
	lastRxBytes uint64
	lastTxBytes uint64
	lastSample  time.Time
	captureMode string
	latest      PacketStats
}

func NewPacketTelemetry() *PacketTelemetry {
	mode := "tcp_info + /proc/net/dev"
	if strings.EqualFold(os.Getenv("ENABLE_TCPDUMP"), "true") {
		if _, err := exec.LookPath("tcpdump"); err == nil {
			mode = "tcpdump + tcp_info"
		}
	}
	return &PacketTelemetry{
		captureMode: mode,
		latest: PacketStats{
			CaptureMode: mode,
			UpdatedAt:   time.Now().UTC().Format(time.RFC3339),
		},
	}
}

// Sample updates host RX/TX throughput and summarizes active flow telemetry
func (pt *PacketTelemetry) Sample(connections []Connection) PacketStats {
	rxBytes, txBytes := readProcNetDev("/proc/net/dev")
	now := time.Now()

	totalRetrans := 0
	for _, c := range connections {
		totalRetrans += c.Retrans
	}

	pt.mu.Lock()
	defer pt.mu.Unlock()

	var rxMbps, txMbps float64
	if !pt.lastSample.IsZero() {
		elapsed := now.Sub(pt.lastSample).Seconds()
		if elapsed > 0 && rxBytes >= pt.lastRxBytes && txBytes >= pt.lastTxBytes {
			rxMbps = (float64(rxBytes-pt.lastRxBytes) * 8) / (elapsed * 1_000_000)
			txMbps = (float64(txBytes-pt.lastTxBytes) * 8) / (elapsed * 1_000_000)
		}
	}

	pt.lastRxBytes = rxBytes
	pt.lastTxBytes = txBytes
	pt.lastSample = now

	pt.latest = PacketStats{
		TotalRxBytes:    rxBytes,
		TotalTxBytes:    txBytes,
		RxMbps:          math.Round(rxMbps*100) / 100,
		TxMbps:          math.Round(txMbps*100) / 100,
		ActiveFlows:     len(connections),
		TotalRetransmit: totalRetrans,
		CaptureMode:     pt.captureMode,
		UpdatedAt:       now.UTC().Format(time.RFC3339),
	}

	return pt.latest
}

func (pt *PacketTelemetry) Latest() PacketStats {
	pt.mu.RLock()
	defer pt.mu.RUnlock()
	return pt.latest
}

// readProcNetDev sums non-loopback RX and TX bytes from Linux /proc/net/dev
func readProcNetDev(path string) (uint64, uint64) {
	f, err := os.Open(path)
	if err != nil {
		return 0, 0
	}
	defer f.Close()

	var totalRx, totalTx uint64
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		colonIdx := strings.Index(line, ":")
		if colonIdx <= 0 {
			continue
		}
		iface := strings.TrimSpace(line[:colonIdx])
		if iface == "lo" {
			continue
		}
		fields := strings.Fields(line[colonIdx+1:])
		if len(fields) < 9 {
			continue
		}
		rx, err1 := strconv.ParseUint(fields[0], 10, 64)
		tx, err2 := strconv.ParseUint(fields[8], 10, 64)
		if err1 == nil && err2 == nil {
			totalRx += rx
			totalTx += tx
		}
	}
	return totalRx, totalTx
}

// parseTCPInfoLine extracts RTT (ms), send rate (Mbps), and retransmits from `ss -ti` detail lines
func parseTCPInfoLine(line string) (latencyMs float64, bandwidthMbps float64, retrans int) {
	if m := rttRegex.FindStringSubmatch(line); len(m) >= 2 {
		if v, err := strconv.ParseFloat(m[1], 64); err == nil {
			latencyMs = math.Round(v*10) / 10
		}
	}

	if m := sendRateRe.FindStringSubmatch(line); len(m) >= 3 {
		if val, err := strconv.ParseFloat(m[1], 64); err == nil {
			switch m[2] {
			case "Gbps":
				bandwidthMbps = val * 1000
			case "Mbps":
				bandwidthMbps = val
			case "Kbps":
				bandwidthMbps = val / 1000
			case "bps":
				bandwidthMbps = val / 1_000_000
			}
			bandwidthMbps = math.Round(bandwidthMbps*100) / 100
		}
	}

	if m := retransRegex.FindStringSubmatch(line); len(m) >= 2 {
		if v, err := strconv.Atoi(m[1]); err == nil {
			retrans = v
		}
	}

	return latencyMs, bandwidthMbps, retrans
}
