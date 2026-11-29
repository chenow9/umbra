// Package obs is the process-wide structured logger.
package obs

import (
	"log/slog"
	"os"
	"strings"
	"sync"
)

var once sync.Once

// ParseLevel parses UMBRA_LOG_LEVEL values (debug, info, warn, error).
// Empty or unrecognized values default to slog.LevelInfo.
func ParseLevel(raw string) slog.Level {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "debug":
		return slog.LevelDebug
	case "warn", "warning":
		return slog.LevelWarn
	case "error":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}

// Level returns the configured process log level from UMBRA_LOG_LEVEL.
func Level() slog.Level {
	return ParseLevel(os.Getenv("UMBRA_LOG_LEVEL"))
}

// Init installs a JSON structured logger on stderr (used by umbrad).
func Init() {
	once.Do(func() {
		h := slog.NewJSONHandler(os.Stderr, &slog.HandlerOptions{Level: Level()})
		slog.SetDefault(slog.New(h))
	})
}

// InitText installs a human-readable structured text logger on stderr
// (used by CLI clients umbra-node and umbra-visit).
func InitText() {
	once.Do(func() {
		h := slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: Level()})
		slog.SetDefault(slog.New(h))
	})
}
