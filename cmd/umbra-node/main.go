package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"log/slog"
	"os"
	"runtime"
	"strings"
	"time"

	"umbra/internal/node"
	"umbra/internal/obs"
	"umbra/internal/retry"
	"umbra/internal/tlscfg"
)

type config struct {
	server  string
	token   string
	caFile  string
	tlsConf *tls.Config
	plain   bool
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "doctor" {
		os.Exit(runDoctor(os.Args[2:]))
	}
	obs.InitText()
	cfg, err := loadConfig()
	if err != nil {
		log.Fatal(err)
	}
	handled, err := runPlatformService(func(ctx context.Context) error { return run(ctx, cfg) })
	if err != nil {
		log.Fatal(err)
	}
	if handled {
		return
	}
	if err := run(context.Background(), cfg); err != nil {
		log.Fatal(err)
	}
}

func runDoctor(args []string) int {
	fs := flag.NewFlagSet("doctor", flag.ContinueOnError)
	server := fs.String("server", env("UMBRA_SERVER", "127.0.0.1:4400"), "入口控制通道")
	token := fs.String("token", os.Getenv("UMBRA_TOKEN"), "节点凭证")
	tokenFile := fs.String("token-file", env("UMBRA_TOKEN_FILE", ""), "从文件读取节点凭证")
	caFile := fs.String("tls-ca", env("UMBRA_TLS_CA", ""), "入口 CA 证书")
	plain := fs.Bool("plain", false, "不加密（仅调试）")
	timeout := fs.Duration("timeout", 8*time.Second, "单步检查超时时间")
	asJSON := fs.Bool("json", false, "以 JSON 格式输出结果")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	tok := strings.TrimSpace(*token)
	if *tokenFile != "" {
		b, err := os.ReadFile(*tokenFile)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[FAIL] 读取 --token-file 失败: %v\n", err)
			return 1
		}
		tok = strings.TrimSpace(string(b))
	}
	var tlsConf *tls.Config
	if !*plain {
		if *caFile == "" {
			fmt.Fprintln(os.Stderr, "[FAIL] 缺少 --tls-ca / UMBRA_TLS_CA（若入口未开启 TLS 请传 --plain）")
			return 1
		}
		c, err := tlscfg.Client(*caFile)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[FAIL] 加载 --tls-ca %s 失败: %v\n", *caFile, err)
			return 1
		}
		tlsConf = c
	}
	report := node.Doctor(context.Background(), node.DoctorOptions{
		Server:  *server,
		Token:   tok,
		TLSConf: tlsConf,
		Plain:   *plain,
		Timeout: *timeout,
	})
	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(report)
	} else {
		fmt.Print(node.FormatDoctorReport(report))
	}
	if report.OK {
		return 0
	}
	return 1
}

func loadConfig() (config, error) {
	server := flag.String("server", env("UMBRA_SERVER", "127.0.0.1:4400"), "入口控制通道")
	token := flag.String("token", os.Getenv("UMBRA_TOKEN"), "登记时签发的凭证（优先用 --token-file 或 UMBRA_TOKEN，避免出现在进程参数中）")
	tokenFile := flag.String("token-file", env("UMBRA_TOKEN_FILE", ""), "从文件读取凭证，内容为单行凭证")
	caFile := flag.String("tls-ca", env("UMBRA_TLS_CA", ""), "入口 CA 证书")
	plain := flag.Bool("plain", false, "不加密（仅调试）")
	flag.Parse()
	if *tokenFile != "" {
		b, err := os.ReadFile(*tokenFile)
		if err != nil {
			return config{}, fmt.Errorf("read --token-file: %w", err)
		}
		*token = strings.TrimSpace(string(b))
	}
	if *token == "" {
		return config{}, fmt.Errorf("missing --token / --token-file / UMBRA_TOKEN")
	}
	var tlsConf *tls.Config
	if !*plain {
		if *caFile == "" {
			return config{}, fmt.Errorf("控制通道需要 --tls-ca / UMBRA_TLS_CA")
		}
		c, err := tlscfg.Client(*caFile)
		if err != nil {
			return config{}, fmt.Errorf("load --tls-ca %s: %w", *caFile, err)
		}
		tlsConf = c
	}
	return config{server: *server, token: *token, caFile: *caFile, tlsConf: tlsConf}, nil
}

func run(ctx context.Context, cfg config) error {
	slog.Info("umbra-node starting",
		"server", cfg.server,
		"tls", cfg.tlsConf != nil,
		"ca", cfg.caFile,
		"version", node.Version,
		"os", runtime.GOOS,
		"arch", runtime.GOARCH,
	)
	backoff := retry.Initial
	for {
		connected := false
		err := node.RunContextWithReady(ctx, cfg.server, cfg.token, cfg.tlsConf, func() {
			connected = true
		})
		if connected {
			backoff = retry.Initial
		}
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			if errors.Is(err, node.ErrRevoked) {
				slog.Error("node credential revoked; stopping", "server", cfg.server)
				return err
			}
			slog.Warn("node session ended; retrying", "server", cfg.server, "err", err, "retry_in", backoff.String())
			if !retry.Sleep(ctx, backoff) {
				return nil
			}
			backoff = retry.Next(backoff)
			continue
		}
		if ctx.Err() != nil {
			return nil
		}
		backoff = retry.Initial
	}
}

func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
