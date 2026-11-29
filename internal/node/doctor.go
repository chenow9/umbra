package node

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"time"

	"github.com/hashicorp/yamux"

	"umbra/internal/muxcfg"
	"umbra/internal/preface"
	"umbra/internal/wire"
)

// DoctorOptions configures a one-shot connectivity self-check against a gateway.
type DoctorOptions struct {
	Server  string
	Token   string
	TLSConf *tls.Config
	Plain   bool
	Timeout time.Duration
}

// DoctorStep describes one check in the connectivity pipeline.
type DoctorStep struct {
	Name       string `json:"name"`
	OK         bool   `json:"ok"`
	Skipped    bool   `json:"skipped,omitempty"`
	DurationMs int64  `json:"durationMs"`
	Detail     string `json:"detail,omitempty"`
	Hint       string `json:"hint,omitempty"`
}

// DoctorReport summarizes all self-check steps.
type DoctorReport struct {
	Server      string       `json:"server"`
	Version     string       `json:"version"`
	OK          bool         `json:"ok"`
	NodeID      string       `json:"nodeId,omitempty"`
	GateVersion string       `json:"gateVersion,omitempty"`
	Steps       []DoctorStep `json:"steps"`
}

// Doctor runs a non-destructive end-to-end check: DNS -> TCP -> TLS/CA -> Auth/Yamux.
// It never replaces or disconnects an already running node session.
func Doctor(ctx context.Context, opts DoctorOptions) DoctorReport {
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = 8 * time.Second
	}
	report := DoctorReport{
		Server:  opts.Server,
		Version: Version,
	}

	// 1. Address & DNS resolution
	t0 := time.Now()
	host, port, err := net.SplitHostPort(strings.TrimSpace(opts.Server))
	if err != nil || host == "" || port == "" {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "dns",
			OK:         false,
			DurationMs: time.Since(t0).Milliseconds(),
			Detail:     fmt.Sprintf("无效地址 %q: %v", opts.Server, err),
			Hint:       "请检查 --server 格式，必须包含主机和端口（例如 gate.example.com:4400）。",
		})
		return report
	}
	if ip := net.ParseIP(host); ip != nil {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "dns",
			OK:         true,
			DurationMs: time.Since(t0).Milliseconds(),
			Detail:     fmt.Sprintf("使用 IP 地址 %s（端口 %s）", ip.String(), port),
		})
	} else {
		dnsCtx, cancel := context.WithTimeout(ctx, timeout)
		addrs, derr := net.DefaultResolver.LookupHost(dnsCtx, host)
		cancel()
		if derr != nil || len(addrs) == 0 {
			report.Steps = append(report.Steps, DoctorStep{
				Name:       "dns",
				OK:         false,
				DurationMs: time.Since(t0).Milliseconds(),
				Detail:     fmt.Sprintf("解析 %s 失败: %v", host, derr),
				Hint:       "请检查本机 DNS 配置或确认入口域名拼写正确。",
			})
			return report
		}
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "dns",
			OK:         true,
			DurationMs: time.Since(t0).Milliseconds(),
			Detail:     fmt.Sprintf("%s -> %s", host, strings.Join(addrs, ", ")),
		})
	}

	// 2. TCP dial
	t1 := time.Now()
	dialCtx, cancelDial := context.WithTimeout(ctx, timeout)
	raw, err := (&net.Dialer{Timeout: timeout}).DialContext(dialCtx, "tcp", opts.Server)
	cancelDial()
	if err != nil {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "tcp",
			OK:         false,
			DurationMs: time.Since(t1).Milliseconds(),
			Detail:     err.Error(),
			Hint:       fmt.Sprintf("无法连接到 %s：请确认入口服务 umbrad 已启动，且防火墙/安全组已放行 TCP %s。", opts.Server, port),
		})
		return report
	}
	defer raw.Close()
	report.Steps = append(report.Steps, DoctorStep{
		Name:       "tcp",
		OK:         true,
		DurationMs: time.Since(t1).Milliseconds(),
		Detail:     fmt.Sprintf("已连上 %s", raw.RemoteAddr().String()),
	})

	// 3. TLS handshake & CA validation
	conn := raw
	if opts.Plain || opts.TLSConf == nil {
		report.Steps = append(report.Steps, DoctorStep{
			Name:    "tls",
			OK:      true,
			Skipped: true,
			Detail:  "已使用 --plain 跳过 TLS 加密（仅建议调试使用）",
		})
	} else {
		t2 := time.Now()
		tlsCtx, cancelTLS := context.WithTimeout(ctx, timeout)
		tc := tls.Client(raw, opts.TLSConf.Clone())
		terr := tc.HandshakeContext(tlsCtx)
		cancelTLS()
		if terr != nil {
			hint := "请确认 --tls-ca 指向的 ca.crt 与当前入口证书一致；若入口使用 --plain 启动，请核对两端 TLS 模式。"
			if strings.Contains(terr.Error(), "first record does not look like a TLS handshake") {
				hint = "对端返回了非 TLS 数据：入口可能开启了 --plain，或者该端口运行的是其他服务。"
			} else if strings.Contains(terr.Error(), "unknown authority") || strings.Contains(terr.Error(), "certificate") {
				hint = "CA 证书校验未通过：请重新从控制台下载或复制最新一键命令中的 ca.crt。"
			}
			report.Steps = append(report.Steps, DoctorStep{
				Name:       "tls",
				OK:         false,
				DurationMs: time.Since(t2).Milliseconds(),
				Detail:     terr.Error(),
				Hint:       hint,
			})
			return report
		}
		st := tc.ConnectionState()
		detail := fmt.Sprintf("TLS %s / %s", tls.VersionName(st.Version), tls.CipherSuiteName(st.CipherSuite))
		if len(st.PeerCertificates) > 0 {
			cert := st.PeerCertificates[0]
			detail += fmt.Sprintf("（证书到期：%s）", cert.NotAfter.Format("2006-01-02"))
		}
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "tls",
			OK:         true,
			DurationMs: time.Since(t2).Milliseconds(),
			Detail:     detail,
		})
		conn = tc
	}

	// 4. Preface, token auth & yamux control stream check
	t3 := time.Now()
	if strings.TrimSpace(opts.Token) == "" {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: 0,
			Detail:     "未提供节点凭证",
			Hint:       "请通过 --token-file、UMBRA_TOKEN 或 --token 传入节点凭证。",
		})
		return report
	}
	_ = conn.SetDeadline(time.Now().Add(timeout))
	if err := preface.Write(conn, preface.KindNode, opts.Token); err != nil {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     fmt.Sprintf("发送握手头失败: %v", err),
			Hint:       "连接在握手阶段中断，请检查中间网络或代理是否拦截了非 HTTP 流量。",
		})
		return report
	}
	sess, err := yamux.Client(conn, muxcfg.Config())
	if err != nil {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     fmt.Sprintf("初始化多路复用失败: %v", err),
			Hint:       "请确认两端版本兼容且网络未中断。",
		})
		return report
	}
	defer sess.Close()
	ctrl, err := sess.OpenStream()
	if err != nil {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     fmt.Sprintf("打开控制流失败: %v", err),
			Hint:       "入口在鉴权后立即关闭了连接：凭证可能无效、已过期或已吊销，请在控制台轮换节点凭证。",
		})
		return report
	}
	wc := wire.NewConn(ctrl)
	if err := wc.SendJSON("Doctor", map[string]string{"version": Version}); err != nil {
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     fmt.Sprintf("发送自检帧失败: %v", err),
			Hint:       "入口已关闭连接：请检查节点凭证是否有效、未过期且未被吊销。",
		})
		return report
	}
	env, err := wc.Read()
	if err != nil {
		hint := "入口关闭了连接：节点凭证可能无效、已过期或已被吊销，请在控制台轮换凭证后重试。"
		if !errors.Is(err, io.EOF) && !strings.Contains(err.Error(), "closed") {
			hint = "等待入口响应超时或出错，请检查网络稳定性及服务端日志。"
		}
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     err.Error(),
			Hint:       hint,
		})
		return report
	}
	switch env.Type {
	case "DoctorOk":
		var body struct {
			NodeID  string `json:"node_id"`
			Version string `json:"version"`
		}
		_ = json.Unmarshal(env.Body, &body)
		report.NodeID = body.NodeID
		report.GateVersion = body.Version
		detail := fmt.Sprintf("凭证有效，控制通道畅通（节点 ID: %s）", body.NodeID)
		if body.Version != "" && body.Version != Version {
			detail += fmt.Sprintf("；注意：本机版本 %s 与入口版本 %s 不一致", Version, body.Version)
		}
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         true,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     detail,
		})
		report.OK = true
		return report
	case "Dropped":
		var body struct {
			Reason string `json:"reason"`
		}
		_ = json.Unmarshal(env.Body, &body)
		if body.Reason == "bad_hello" {
			// Older umbrad that accepted preface+token+yamux but does not recognize "Doctor".
			report.Steps = append(report.Steps, DoctorStep{
				Name:       "auth",
				OK:         true,
				DurationMs: time.Since(t3).Milliseconds(),
				Detail:     "凭证与加密控制通道已通过（对端为旧版入口，未返回节点详情）",
			})
			report.OK = true
			return report
		}
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     fmt.Sprintf("入口拒绝连接: %s", body.Reason),
			Hint:       "请检查节点状态是否已被吊销或达到并发限制。",
		})
		return report
	default:
		report.Steps = append(report.Steps, DoctorStep{
			Name:       "auth",
			OK:         false,
			DurationMs: time.Since(t3).Milliseconds(),
			Detail:     fmt.Sprintf("收到未知响应帧: %s", env.Type),
			Hint:       "请检查客户端与入口版本是否匹配。",
		})
		return report
	}
}

// FormatDoctorReport renders a human-readable multi-line diagnostic report.
func FormatDoctorReport(r DoctorReport) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Umbra Node 自检（版本 %s -> %s）\n", r.Version, r.Server)
	labels := map[string]string{
		"dns":  "地址与 DNS",
		"tcp":  "TCP 连通性",
		"tls":  "TLS 与 CA 校验",
		"auth": "凭证与控制通道",
	}
	for _, s := range r.Steps {
		tag := "[OK]  "
		if s.Skipped {
			tag = "[SKIP]"
		} else if !s.OK {
			tag = "[FAIL]"
		}
		label := labels[s.Name]
		if label == "" {
			label = s.Name
		}
		if s.Skipped {
			fmt.Fprintf(&b, "%s %s: %s\n", tag, label, s.Detail)
		} else {
			fmt.Fprintf(&b, "%s %s (%dms): %s\n", tag, label, s.DurationMs, s.Detail)
		}
		if s.Hint != "" {
			fmt.Fprintf(&b, "       建议: %s\n", s.Hint)
		}
	}
	if r.OK {
		b.WriteString("结果：全部检查通过，节点可以正常连接入口。\n")
	} else {
		b.WriteString("结果：检测到连接问题，请按上述建议排查后重试。\n")
	}
	return b.String()
}
