package gate

import (
	"encoding/json"
	"log/slog"
	"net"
	"sync"
	"time"

	"github.com/hashicorp/yamux"

	"umbra/internal/policy"
	"umbra/internal/wire"
)

func (s *Server) runVisitor(raw net.Conn, sess *yamux.Session, wc *wire.Conn, first wire.Envelope) {
	ip := policy.NormalizeIP(raw.RemoteAddr().String())
	var b struct {
		Ticket string `json:"ticket"`
	}
	if err := json.Unmarshal(first.Body, &b); err != nil || b.Ticket == "" {
		slog.Warn("visitor rejected", "ip", ip, "reason", "bad_ticket", "detail", "missing_or_malformed")
		_ = wc.SendJSON("Dropped", map[string]string{"reason": "bad_ticket"})
		return
	}
	ticketHash := TicketHash(b.Ticket)
	t, ok := s.lookupTicket(ticketHash)
	if !ok {
		slog.Warn("visitor rejected", "ip", ip, "reason", "bad_ticket", "detail", "unknown_or_expired")
		_ = wc.SendJSON("Dropped", map[string]string{"reason": "bad_ticket"})
		return
	}
	m, nodeID, ok := s.mappingByID(t.MappingID)
	if !ok || !m.Enabled || m.Mode != "visitor" {
		detail := "not_found"
		if ok && !m.Enabled {
			detail = "disabled"
		} else if ok && m.Mode != "visitor" {
			detail = "mode_" + m.Mode
		}
		slog.Warn("visitor rejected", "ip", ip, "mapping", t.MappingID, "reason", "no_mapping", "detail", detail)
		_ = wc.SendJSON("Dropped", map[string]string{"reason": "no_mapping"})
		return
	}
	if !policy.CidrAllowed(ip, m.AllowCidrs) {
		slog.Warn("visitor rejected", "ip", ip, "mapping", m.ID, "name", m.Name, "reason", "acl")
		_ = wc.SendJSON("Dropped", map[string]string{"reason": "acl"})
		return
	}
	s.mu.Lock()
	ac := s.nodes[nodeID]
	online := ac != nil && ac.online && ac.sess != nil
	s.mu.Unlock()
	if !online {
		slog.Warn("visitor rejected", "ip", ip, "mapping", m.ID, "name", m.Name, "node", nodeID, "reason", "offline")
		_ = wc.SendJSON("Dropped", map[string]string{"reason": "offline"})
		return
	}
	visID := "vis_" + hexCookie(newUDPCookie())[:16]
	keys := s.issueUDP(raw)
	s.mu.Lock()
	vu := &visitUDP{id: visID, mapID: m.ID, nodeID: nodeID, proto: m.Proto, mode: m.Mode, mux: sess, ticket: ticketHash}
	if keys != nil {
		vu.cookie, vu.in, vu.out = keys.cookie, keys.in, keys.out
	}
	// Re-check under the lock: the ticket may have been revoked between
	// lookupTicket and registration, in which case the kick already ran.
	if cur, still := s.tix[ticketHash]; !still || cur.MappingID != m.ID {
		s.mu.Unlock()
		slog.Warn("visitor rejected", "ip", ip, "mapping", m.ID, "reason", "bad_ticket", "detail", "revoked_during_handshake")
		_ = wc.SendJSON("Dropped", map[string]string{"reason": "bad_ticket"})
		return
	} else {
		vu.armExpiry(cur.Until)
	}
	s.visits[visID] = vu
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.visits, visID)
		if vu.expire != nil {
			vu.expire.Stop()
		}
		s.mu.Unlock()
		s.dropVisitUDP(visID)
	}()
	hello := map[string]any{
		"mapping_id": m.ID, "proto": m.Proto, "name": m.Name,
		"visit_id": visID, "udp_mode": string(s.udpMode),
	}
	if keys != nil {
		hello["udp_cookie"] = hexCookie(keys.cookie)
	}
	if err := wc.SendJSON("VisitOk", hello); err != nil {
		slog.Warn("visitor send VisitOk failed", "visit", visID, "ip", ip, "mapping", m.ID, "err", err)
		return
	}
	slog.Info("visitor connected", "visit", visID, "ip", ip, "mapping", m.ID, "name", m.Name, "node", nodeID, "proto", m.Proto, "udp_mode", s.udpMode, "udp_ready", keys != nil)
	go func() {
		for {
			if _, err := wc.Read(); err != nil {
				slog.Debug("visitor control closed", "visit", visID, "ip", ip, "mapping", m.ID, "err", err)
				_ = sess.Close()
				return
			}
		}
	}()
	for {
		st, err := sess.AcceptStream()
		if err != nil {
			slog.Info("visitor disconnected", "visit", visID, "ip", ip, "mapping", m.ID, "err", err)
			return
		}
		go s.handleVisitStream(st, m, nodeID, ip, portOf(raw.RemoteAddr()))
	}
}

// handleVisitStream forwards one visitor-opened stream to the node. visIP
// and visPort are the address the gateway accepted the visitor session
// from; they are what the node is told the peer is.
func (s *Server) handleVisitStream(st net.Conn, m wire.Mapping, nodeID, visIP string, visPort int) {
	defer st.Close()
	_ = st.SetDeadline(time.Now().Add(8 * time.Second))
	o, err := wire.ReadOpen(st)
	if err != nil {
		slog.Warn("visitor stream open read failed", "mapping", m.ID, "ip", visIP, "err", err)
		return
	}
	_ = st.SetDeadline(time.Time{})
	if o.MappingID != "" && o.MappingID != m.ID {
		slog.Warn("visitor stream mapping mismatch", "want", m.ID, "got", o.MappingID, "ip", visIP)
		return
	}
	o.MappingID = m.ID
	o.Via = "visitor"
	if o.Proto != "" && o.Proto != m.Proto {
		slog.Warn("visitor stream proto mismatch", "mapping", m.ID, "want", m.Proto, "got", o.Proto, "ip", visIP)
		return
	}
	o.Proto = m.Proto
	s.mu.Lock()
	e := s.ent[m.ID]
	s.mu.Unlock()
	if e == nil {
		slog.Warn("visitor stream entry missing", "mapping", m.ID, "ip", visIP)
		return
	}
	if o.Proto == "udp" || m.Proto == "udp" {
		if s.udpMode == UDPRequired {
			slog.Warn("visitor udp yamux stream rejected", "mapping", m.ID, "ip", visIP, "reason", "udp_uplane_required")
			return
		}
		s.bridgeUDP(e, nodeID, st, o)
		return
	}
	// The visitor fills PeerIP/PeerPort with its own local client's
	// address, which is attacker-controlled and meaningless to the node.
	// Replace it with the address the gateway actually accepted the
	// visitor from so node-side logs and any future peer-based policy see
	// the real source. UDP keeps the visitor-supplied values: there they
	// are a flow key that the node echoes back and the visitor uses to
	// route replies to the right local client.
	o.PeerIP, o.PeerPort = visIP, visPort
	s.spliceToNode(e, st, o)
}

func (s *Server) bridgeUDP(e *entry, nodeID string, peer net.Conn, o wire.StreamOpen) {
	st, e2, err := s.openToNode(nodeID, o)
	if err != nil {
		slog.Warn("visitor udp open to node failed", "mapping", o.MappingID, "node", nodeID, "err", err)
		return
	}
	if e2 != nil {
		e = e2
	}
	defer e.release()
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		for {
			p, err := wire.ReadDatagram(peer)
			if err != nil {
				_ = st.Close()
				return
			}
			if !e.take(len(p)) {
				continue
			}
			if err := wire.WriteDatagram(st, p); err != nil {
				return
			}
			e.in.Add(int64(len(p)))
			e.pin.Add(1)
		}
	}()
	go func() {
		defer wg.Done()
		for {
			p, err := wire.ReadDatagram(st)
			if err != nil {
				_ = peer.Close()
				return
			}
			if !e.take(len(p)) {
				continue
			}
			if err := wire.WriteDatagram(peer, p); err != nil {
				return
			}
			e.out.Add(int64(len(p)))
			e.pout.Add(1)
		}
	}()
	wg.Wait()
	_ = st.Close()
	_ = peer.Close()
}
