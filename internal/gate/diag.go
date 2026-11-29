package gate

import (
	"errors"
	"io"
	"strings"
	"sync"
	"time"
)

const diagRingCap = 64

// DiagEvent records a sanitized connection/handshake failure or disconnect event
// for operator troubleshooting in the web console.
type DiagEvent struct {
	Time   time.Time `json:"time"`
	IP     string    `json:"ip"`
	NodeID string    `json:"nodeId,omitempty"`
	Kind   string    `json:"kind"`   // "handshake" | "disconnect"
	Stage  string    `json:"stage"`  // "tls" | "preface" | "auth" | "session" | "yamux" | "first_frame" | "enroll" | "runtime" | "control"
	Reason string    `json:"reason"` // machine-readable reason code
	Detail string    `json:"detail,omitempty"`
}

type diagStore struct {
	mu     sync.Mutex
	ring   []DiagEvent
	byNode map[string]DiagEvent
}

func (d *diagStore) record(ev DiagEvent) {
	if ev.Time.IsZero() {
		ev.Time = time.Now().UTC()
	}
	if len(ev.Detail) > 200 {
		ev.Detail = ev.Detail[:200] + "…"
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.ring) >= diagRingCap {
		copy(d.ring, d.ring[1:])
		d.ring[len(d.ring)-1] = ev
	} else {
		d.ring = append(d.ring, ev)
	}
	if ev.NodeID != "" {
		if d.byNode == nil {
			d.byNode = map[string]DiagEvent{}
		}
		d.byNode[ev.NodeID] = ev
	}
}

func (d *diagStore) recent(limit int, nodeID string) []DiagEvent {
	if limit <= 0 || limit > diagRingCap {
		limit = diagRingCap
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	out := make([]DiagEvent, 0, min(limit, len(d.ring)))
	for i := len(d.ring) - 1; i >= 0 && len(out) < limit; i-- {
		ev := d.ring[i]
		if nodeID != "" {
			// Include events specifically for this node AND unattributed pre-auth
			// handshake failures (tls/preface/auth) so a node failing before Enroll
			// still surfaces actionable diagnostics.
			if ev.NodeID != nodeID && !(ev.NodeID == "" && ev.Kind == "handshake") {
				continue
			}
		}
		out = append(out, ev)
	}
	return out
}

func (d *diagStore) lastForNode(nodeID string) (DiagEvent, bool) {
	if nodeID == "" {
		return DiagEvent{}, false
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	ev, ok := d.byNode[nodeID]
	return ev, ok
}

func classifyDisconnectReason(err error) string {
	if err == nil {
		return "closed"
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return "eof"
	}
	msg := strings.ToLower(err.Error())
	switch {
	case strings.Contains(msg, "timeout") || strings.Contains(msg, "deadline"):
		return "timeout"
	case strings.Contains(msg, "reset by peer"):
		return "connection_reset"
	case strings.Contains(msg, "use of closed"):
		return "closed_by_server"
	default:
		return "io_error"
	}
}

// GateVersion returns the current gateway/protocol software version.
func (s *Server) GateVersion() string { return gateVersion }

// RecentDiag returns up to limit recent diagnostic events, newest first.
// When nodeID is non-empty, results are filtered to that node plus unattributed
// pre-auth handshake failures.
func (s *Server) RecentDiag(limit int, nodeID string) []DiagEvent {
	return s.diag.recent(limit, nodeID)
}

// NodeLastDiag returns the most recent diagnostic event recorded for nodeID.
func (s *Server) NodeLastDiag(nodeID string) (DiagEvent, bool) {
	return s.diag.lastForNode(nodeID)
}
