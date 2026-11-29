package control

import (
	"encoding/json"
	"net"
	"strings"
	"testing"
	"time"

	"umbra/internal/preface"
)

func TestNodeTagsCreateUpdateFilterAndTransfer(t *testing.T) {
	_, srv, _ := newTestConsole(t)

	// 1. Create node with tags (including duplicate casing and whitespace)
	res := doJSON(t, srv, "POST", "/v1/nodes", map[string]any{
		"name": "gpu-box-1",
		"os":   "linux",
		"arch": "amd64",
		"tags": []string{" GPU ", "prod", "gpu", "bj-rack-1"},
	}, nil)
	if res.StatusCode != 200 {
		t.Fatalf("create node %d: %s", res.StatusCode, readBody(t, res))
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(res.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()

	// Create second node with different tag
	res = doJSON(t, srv, "POST", "/v1/nodes", map[string]any{
		"name": "home-nas",
		"os":   "linux",
		"arch": "arm64",
		"tags": []string{"home"},
	}, nil)
	if res.StatusCode != 200 {
		t.Fatalf("create second node %d: %s", res.StatusCode, readBody(t, res))
	}
	res.Body.Close()

	// 2. Reject invalid tag (comma)
	res = doJSON(t, srv, "POST", "/v1/nodes", map[string]any{
		"name": "bad-tag-node",
		"os":   "linux",
		"arch": "amd64",
		"tags": []string{"a,b"},
	}, nil)
	if res.StatusCode != 400 {
		t.Fatalf("expected 400 for invalid tag, got %d", res.StatusCode)
	}
	res.Body.Close()

	// 3. Filter by ?tag=gpu (case-insensitive)
	res = doJSON(t, srv, "GET", "/v1/nodes?tag=gpu", nil, nil)
	if res.StatusCode != 200 {
		t.Fatalf("get nodes by tag %d: %s", res.StatusCode, readBody(t, res))
	}
	var filtered []struct {
		ID              string   `json:"id"`
		Tags            []string `json:"tags"`
		ExpectedVersion string   `json:"expectedVersion"`
	}
	if err := json.NewDecoder(res.Body).Decode(&filtered); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if len(filtered) != 1 || filtered[0].ID != created.ID {
		t.Fatalf("expected 1 gpu node, got %+v", filtered)
	}
	if strings.Join(filtered[0].Tags, "|") != "GPU|prod|bj-rack-1" {
		t.Fatalf("unexpected normalized tags: %+v", filtered[0].Tags)
	}
	if filtered[0].ExpectedVersion == "" {
		t.Fatal("expectedVersion should be populated")
	}

	// 4. Filter by ?q=bj-rack-1 (full-text search includes tags)
	res = doJSON(t, srv, "GET", "/v1/nodes?q=bj-rack-1", nil, nil)
	if res.StatusCode != 200 {
		t.Fatalf("get nodes by q %d", res.StatusCode)
	}
	var byQ []struct{ ID string }
	if err := json.NewDecoder(res.Body).Decode(&byQ); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if len(byQ) != 1 || byQ[0].ID != created.ID {
		t.Fatalf("expected q search to match tag, got %+v", byQ)
	}

	// 5. Update tags via PATCH
	res = doJSON(t, srv, "PATCH", "/v1/nodes/"+created.ID, map[string]any{
		"tags": []string{"staging", "ml"},
	}, nil)
	if res.StatusCode != 200 {
		t.Fatalf("patch tags %d: %s", res.StatusCode, readBody(t, res))
	}
	var patched struct {
		Tags []string `json:"tags"`
	}
	if err := json.NewDecoder(res.Body).Decode(&patched); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if strings.Join(patched.Tags, "|") != "staging|ml" {
		t.Fatalf("expected updated tags, got %+v", patched.Tags)
	}

	// 6. Export bundle includes tags
	res = doJSON(t, srv, "POST", "/v1/export", map[string]any{
		"nodes": []map[string]any{{"id": created.ID}},
	}, nil)
	if res.StatusCode != 200 {
		t.Fatalf("export %d: %s", res.StatusCode, readBody(t, res))
	}
	var bundle ConfigBundle
	if err := json.NewDecoder(res.Body).Decode(&bundle); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if len(bundle.Nodes) != 1 || strings.Join(bundle.Nodes[0].Tags, "|") != "staging|ml" {
		t.Fatalf("export missing tags: %+v", bundle.Nodes)
	}
}

func TestDiagnosticsEndpointRecordsHandshakeFailures(t *testing.T) {
	c, srv, _ := newTestConsole(t)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() { _ = c.Gate.ServeControl(ln) }()

	// Trigger an invalid node token handshake failure
	conn, err := net.DialTimeout("tcp", ln.Addr().String(), 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	_ = preface.Write(conn, preface.KindNode, "umbra_boot_nonexistent")
	// Wait for gate to close the connection
	buf := make([]byte, 16)
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, _ = conn.Read(buf)
	_ = conn.Close()

	// Query /v1/diagnostics?nodeId=nde_new (should include unattributed pre-auth failure)
	res := doJSON(t, srv, "GET", "/v1/diagnostics?nodeId=nde_new&limit=5", nil, nil)
	if res.StatusCode != 200 {
		t.Fatalf("diagnostics %d: %s", res.StatusCode, readBody(t, res))
	}
	var diag struct {
		GateVersion string `json:"gateVersion"`
		Events      []struct {
			Kind   string `json:"kind"`
			Stage  string `json:"stage"`
			Reason string `json:"reason"`
		} `json:"events"`
	}
	if err := json.NewDecoder(res.Body).Decode(&diag); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if diag.GateVersion == "" {
		t.Fatal("expected gateVersion in /v1/diagnostics")
	}
	found := false
	for _, ev := range diag.Events {
		if ev.Stage == "auth" && ev.Reason == "invalid_or_expired_node_token" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected invalid_or_expired_node_token diag event, got %+v", diag.Events)
	}
}
