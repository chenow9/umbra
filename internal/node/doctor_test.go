package node_test

import (
	"context"
	"net"
	"strings"
	"testing"
	"time"

	"umbra/internal/gate"
	"umbra/internal/node"
	"umbra/internal/stealth"
	"umbra/internal/tlscfg"
)

func TestDoctorEndToEndAndFailureModes(t *testing.T) {
	dir := t.TempDir()
	bundle, err := tlscfg.Ensure(dir)
	if err != nil {
		t.Fatal(err)
	}
	otherBundle, err := tlscfg.Ensure(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	clientTLS, err := tlscfg.Client(bundle.CAFile)
	if err != nil {
		t.Fatal(err)
	}
	wrongTLS, err := tlscfg.Client(otherBundle.CAFile)
	if err != nil {
		t.Fatal(err)
	}

	g := gate.New("127.0.0.1", stealth.New(false))
	g.SetTLS(bundle.TLS.Clone())
	g.SetToken("tok-valid", "nde_doc")
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() { _ = g.ServeControl(ln) }()

	// Start a live node session first so we verify Doctor does NOT disturb it.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ready := make(chan struct{}, 1)
	go func() {
		_ = node.RunContextWithReady(ctx, ln.Addr().String(), "tok-valid", clientTLS.Clone(), func() {
			select {
			case ready <- struct{}{}:
			default:
			}
		})
	}()
	select {
	case <-ready:
	case <-time.After(5 * time.Second):
		t.Fatal("live node did not become ready")
	}

	// 1. Happy path
	rep := node.Doctor(context.Background(), node.DoctorOptions{
		Server:  ln.Addr().String(),
		Token:   "tok-valid",
		TLSConf: clientTLS.Clone(),
		Timeout: 3 * time.Second,
	})
	if !rep.OK {
		t.Fatalf("expected doctor OK, got:\n%s", node.FormatDoctorReport(rep))
	}
	if rep.NodeID != "nde_doc" {
		t.Fatalf("expected NodeID nde_doc, got %q", rep.NodeID)
	}
	if len(rep.Steps) != 4 {
		t.Fatalf("expected 4 steps, got %d", len(rep.Steps))
	}
	// Verify existing live node is still online
	var found bool
	for _, n := range g.Status().Nodes {
		if n.ID == "nde_doc" && n.Online {
			found = true
		}
	}
	if !found {
		t.Fatal("doctor must not disconnect an active node session")
	}

	// 2. Invalid token fails at auth step
	badTok := node.Doctor(context.Background(), node.DoctorOptions{
		Server:  ln.Addr().String(),
		Token:   "tok-wrong",
		TLSConf: clientTLS.Clone(),
		Timeout: 3 * time.Second,
	})
	if badTok.OK {
		t.Fatal("expected doctor failure on wrong token")
	}
	last := badTok.Steps[len(badTok.Steps)-1]
	if last.Name != "auth" || last.OK || last.Hint == "" {
		t.Fatalf("expected auth failure with hint, got %+v", last)
	}

	// 3. Wrong CA fails at tls step
	badCA := node.Doctor(context.Background(), node.DoctorOptions{
		Server:  ln.Addr().String(),
		Token:   "tok-valid",
		TLSConf: wrongTLS.Clone(),
		Timeout: 3 * time.Second,
	})
	if badCA.OK {
		t.Fatal("expected doctor failure on wrong CA")
	}
	last = badCA.Steps[len(badCA.Steps)-1]
	if last.Name != "tls" || last.OK || !strings.Contains(last.Hint, "CA") {
		t.Fatalf("expected tls failure with CA hint, got %+v", last)
	}

	// 4. Invalid address fails at dns step
	badAddr := node.Doctor(context.Background(), node.DoctorOptions{
		Server:  "not-a-host-port",
		Token:   "tok-valid",
		Plain:   true,
		Timeout: 2 * time.Second,
	})
	if badAddr.OK || len(badAddr.Steps) != 1 || badAddr.Steps[0].Name != "dns" {
		t.Fatalf("expected immediate dns failure, got %+v", badAddr)
	}
}
