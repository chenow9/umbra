package gate

import (
	"testing"
	"time"
)

func TestHSLogLimiterFoldsBursts(t *testing.T) {
	var lim hsLogLimiter
	ok, sup := lim.allow("1.2.3.4|auth|bad")
	if !ok || sup != 0 {
		t.Fatalf("first allow = %v %d, want true 0", ok, sup)
	}
	for i := 0; i < 4; i++ {
		if ok, _ := lim.allow("1.2.3.4|auth|bad"); ok {
			t.Fatalf("burst %d should be suppressed", i)
		}
	}
	// Advance past window by backdating entry timestamp.
	lim.mu.Lock()
	lim.seen["1.2.3.4|auth|bad"].last = time.Now().Add(-hsLogInterval - time.Second)
	lim.mu.Unlock()
	ok, sup = lim.allow("1.2.3.4|auth|bad")
	if !ok || sup != 4 {
		t.Fatalf("after window = %v %d, want true 4", ok, sup)
	}
}
