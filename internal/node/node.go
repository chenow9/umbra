package node

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/hashicorp/yamux"

	"umbra/internal/muxcfg"
	"umbra/internal/netutil"
	"umbra/internal/preface"
	"umbra/internal/wire"
	"umbra/internal/xfer"
)

const Version = "0.1.2"

var ErrRevoked = fmt.Errorf("credential revoked")

type session struct {
	server  string
	raw     net.Conn
	id      string
	have    map[string]wire.Mapping
	haveMu  *sync.Mutex
	ctx     context.Context
	phase   string
	onReady func()
}

func Run(server, token string, tlsConf *tls.Config) error {
	return RunContext(context.Background(), server, token, tlsConf)
}

// RunContext keeps a node session alive until the connection ends or ctx is
// cancelled. The cancellable form is used by native service managers so a
// service stop request can close an active tunnel cleanly.
func RunContext(ctx context.Context, server, token string, tlsConf *tls.Config) error {
	return RunContextWithReady(ctx, server, token, tlsConf, nil)
}

// RunContextWithReady behaves like RunContext and invokes onReady once HelloOk
// has been processed so callers can reset reconnect backoff.
func RunContextWithReady(ctx context.Context, server, token string, tlsConf *tls.Config, onReady func()) error {
	slog.Debug("node dialing gateway", "server", server, "tls", tlsConf != nil)
	d := net.Dialer{Timeout: 8 * time.Second}
	raw, err := d.DialContext(ctx, "tcp", server)
	if err != nil {
		return fmt.Errorf("dial tcp %s: %w", server, err)
	}
	baseConn := raw
	done := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			_ = baseConn.Close()
		case <-done:
		}
	}()
	defer close(done)
	_ = raw.SetDeadline(time.Now().Add(8 * time.Second))
	if tlsConf != nil {
		tc := tls.Client(raw, tlsConf)
		if err := tc.Handshake(); err != nil {
			_ = raw.Close()
			return fmt.Errorf("tls handshake %s (check --tls-ca or server TLS mode): %w", server, err)
		}
		raw = tc
	}
	if err := preface.Write(raw, preface.KindNode, token); err != nil {
		_ = raw.Close()
		return fmt.Errorf("write preface %s: %w", server, err)
	}
	_ = raw.SetDeadline(time.Time{})
	defer raw.Close()

	sess, err := yamux.Client(raw, muxcfg.Config())
	if err != nil {
		return fmt.Errorf("yamux init %s: %w", server, err)
	}
	defer sess.Close()

	ctrl, err := sess.OpenStream()
	if err != nil {
		return fmt.Errorf("open control stream %s: %w", server, err)
	}
	wc := wire.NewConn(ctrl)
	host, _ := os.Hostname()
	if err := wc.SendJSON("Enroll", map[string]string{
		"hostname": host,
		"os":       runtime.GOOS,
		"arch":     runtime.GOARCH,
		"version":  Version,
	}); err != nil {
		return fmt.Errorf("send Enroll %s: %w", server, err)
	}

	have := map[string]wire.Mapping{}
	var haveMu sync.Mutex
	sessionCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	rt := &session{
		server:  server,
		raw:     raw,
		have:    have,
		haveMu:  &haveMu,
		ctx:     sessionCtx,
		phase:   "awaiting EnrollOk",
		onReady: onReady,
	}
	go acceptStreams(sess, have, &haveMu)

	for {
		env, err := wc.Read()
		if err != nil {
			if rt.phase == "awaiting EnrollOk" && errors.Is(err, io.EOF) {
				return fmt.Errorf("control read (%s — server closed connection; check node token validity/expiry or TLS/--plain mismatch): %w", rt.phase, err)
			}
			return fmt.Errorf("control read (%s): %w", rt.phase, err)
		}
		if err := onJSON(rt, wc, env); err != nil {
			return err
		}
	}
}

func acceptStreams(sess *yamux.Session, have map[string]wire.Mapping, mu *sync.Mutex) {
	for {
		st, err := sess.AcceptStream()
		if err != nil {
			return
		}
		go handleStream(st, have, mu)
	}
}

func handleStream(st net.Conn, have map[string]wire.Mapping, mu *sync.Mutex) {
	defer st.Close()
	_ = st.SetDeadline(time.Now().Add(8 * time.Second))
	o, err := wire.ReadOpen(st)
	if err != nil {
		slog.Warn("stream open read failed", "err", err)
		return
	}
	_ = st.SetDeadline(time.Time{})
	peer := net.JoinHostPort(o.PeerIP, itoa(o.PeerPort))
	mu.Lock()
	m, ok := have[o.MappingID]
	mu.Unlock()
	if !ok || !m.Enabled {
		slog.Warn("stream rejected: mapping unavailable", "mapping", o.MappingID, "proto", o.Proto, "peer", peer, "found", ok)
		return
	}
	addr := net.JoinHostPort(m.LocalHost, itoa(m.LocalPort))
	proto := m.Proto
	if o.Proto != "" && o.Proto != m.Proto {
		slog.Warn("stream rejected: proto mismatch", "mapping", o.MappingID, "want", m.Proto, "got", o.Proto, "peer", peer)
		return
	}
	if proto == "udp" {
		relayUDP(st, o.MappingID, addr)
		return
	}
	conn, err := net.DialTimeout("tcp", addr, 8*time.Second)
	if err != nil {
		slog.Warn("dial local target failed", "mapping", o.MappingID, "name", m.Name, "target", addr, "peer", peer, "err", err)
		return
	}
	slog.Debug("tcp stream bridged", "mapping", o.MappingID, "target", addr, "peer", peer)
	xfer.CopyBidirectional(conn, st, nil, nil)
}

func relayUDP(st net.Conn, mappingID, addr string) {
	raddr, err := net.ResolveUDPAddr("udp", addr)
	if err != nil {
		slog.Warn("udp target resolve failed", "mapping", mappingID, "target", addr, "err", err)
		return
	}
	u, err := net.DialUDP("udp", nil, raddr)
	if err != nil {
		slog.Warn("udp target dial failed", "mapping", mappingID, "target", addr, "err", err)
		return
	}
	if err := netutil.SetUDPReadBuffer(u); err != nil {
		slog.Warn("udp target buffer setup failed", "mapping", mappingID, "target", addr, "err", err)
		_ = u.Close()
		return
	}
	defer u.Close()
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		buf := make([]byte, 64*1024)
		for {
			n, err := u.Read(buf)
			if n > 0 {
				if err := wire.WriteDatagram(st, buf[:n]); err != nil {
					_ = u.Close()
					return
				}
			}
			if err != nil {
				_ = st.Close()
				return
			}
		}
	}()
	go func() {
		defer wg.Done()
		for {
			p, err := wire.ReadDatagram(st)
			if err != nil {
				_ = u.Close()
				return
			}
			if _, err := u.Write(p); err != nil {
				_ = st.Close()
				return
			}
		}
	}()
	wg.Wait()
}

func onJSON(rt *session, c *wire.Conn, env wire.Envelope) error {
	switch env.Type {
	case "EnrollOk":
		var b struct {
			NodeID string `json:"node_id"`
		}
		_ = json.Unmarshal(env.Body, &b)
		rt.id = b.NodeID
		rt.phase = "awaiting HelloOk"
		slog.Debug("node enroll acknowledged", "node", b.NodeID, "server", rt.server)
		return c.SendJSON("Hello", map[string]string{"node_id": b.NodeID, "version": Version})
	case "HelloOk":
		var b struct {
			Mappings  []wire.Mapping `json:"mappings"`
			UDPCookie string         `json:"udp_cookie"`
			UDPMode   string         `json:"udp_mode"`
		}
		if err := json.Unmarshal(env.Body, &b); err != nil {
			return fmt.Errorf("decode HelloOk: %w", err)
		}
		rt.phase = "connected"
		align(rt.have, rt.haveMu, b.Mappings)
		for _, m := range b.Mappings {
			_ = c.SendJSON("MappingAck", map[string]any{"id": m.ID, "ok": true, "generation": m.Generation})
		}
		slog.Info("node connected",
			"server", rt.server,
			"node", rt.id,
			"mappings", len(b.Mappings),
			"udp_mode", b.UDPMode,
			"uplane", b.UDPCookie != "",
		)
		if rt.onReady != nil {
			rt.onReady()
		}
		if b.UDPMode == "required" || b.UDPMode == "uplane-required" || b.UDPMode == "uplane" {
			if b.UDPCookie == "" || rt.id == "" {
				return fmt.Errorf("uplane required but missing cookie")
			}
		}
		if b.UDPCookie != "" && rt.id != "" {
			go rt.runUDP(b.UDPCookie, b.UDPMode)
		}
	case "MappingSync":
		var b struct {
			Upsert []wire.Mapping `json:"upsert"`
			Delete []string       `json:"delete"`
		}
		_ = json.Unmarshal(env.Body, &b)
		rt.haveMu.Lock()
		for _, id := range b.Delete {
			delete(rt.have, id)
		}
		rt.haveMu.Unlock()
		align(rt.have, rt.haveMu, b.Upsert)
		for _, m := range b.Upsert {
			_ = c.SendJSON("MappingAck", map[string]any{"id": m.ID, "ok": true, "generation": m.Generation})
		}
		for _, id := range b.Delete {
			_ = c.SendJSON("MappingAck", map[string]any{"id": id, "ok": true})
		}
		slog.Info("mappings synced", "node", rt.id, "upsert", len(b.Upsert), "delete", len(b.Delete))
	case "Dropped":
		var b struct {
			Reason string `json:"reason"`
		}
		_ = json.Unmarshal(env.Body, &b)
		if b.Reason != "" {
			return fmt.Errorf("dropped by server: %s", b.Reason)
		}
		return fmt.Errorf("dropped by server")
	case "Revoked":
		return ErrRevoked
	}
	return nil
}

func align(have map[string]wire.Mapping, mu *sync.Mutex, want []wire.Mapping) {
	mu.Lock()
	defer mu.Unlock()
	next := map[string]wire.Mapping{}
	for _, m := range want {
		if m.Enabled {
			next[m.ID] = m
		}
	}
	for id := range have {
		if _, ok := next[id]; !ok {
			delete(have, id)
		}
	}
	for id, m := range next {
		have[id] = m
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [16]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}
