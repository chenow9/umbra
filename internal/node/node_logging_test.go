package node

import (
	"encoding/json"
	"strings"
	"testing"

	"umbra/internal/wire"
)

func TestOnJSONDroppedIncludesReason(t *testing.T) {
	body, _ := json.Marshal(map[string]string{"reason": "bad_token"})
	err := onJSON(&session{server: "127.0.0.1:4400"}, nil, wire.Envelope{Type: "Dropped", Body: body})
	if err == nil || !strings.Contains(err.Error(), "bad_token") {
		t.Fatalf("want dropped reason in error, got %v", err)
	}
}
