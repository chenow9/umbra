# Umbra 控制台 2FA 运维指南

Umbra 的 Web 控制台支持可选的 TOTP 双因素认证（2FA）。**2FA 默认关闭**，且作为持久化配置保存在 `-tls-dir/control.json` 中，可直接在控制台 **设置 → 密码** 中开启、关闭或更换验证器，不再通过环境变量控制。

## 默认行为

- 新部署首次启动只需设置管理员口令即可进入控制台。
- 开启 2FA 后，日常登录需要管理员口令 + 6 位动态验证码（或任意一个未使用的恢复码）。
- 支持 1Password、Google Authenticator、Microsoft Authenticator 等标准 TOTP 应用。
- TOTP 依赖时间，入口服务器和手机应启用时间同步。
- 从旧版本升级时，如果 `control.json` 已存在确认过的 TOTP 绑定，升级后仍保持开启状态；你可以随时在 **设置 → 密码** 中关闭。

## 在设置中开启 / 关闭 2FA

1. 登录控制台并打开 **设置 → 密码**。
2. **开启 2FA**：输入当前管理员口令点击「开启双因素认证」，用验证器扫描二维码（或手动输入密钥），输入 6 位动态验证码完成确认，并离线保存展示的 10 个一次性恢复码。确认前退出或取消不会锁定账号。
3. **关闭 2FA**：在「管理双因素认证」中输入当前管理员口令 + 动态验证码（或恢复码），点击「关闭双因素认证」确认即可。关闭后会清除验证器绑定与恢复码，并退出其他会话。
4. **日常维护**：开启状态下可随时在同一页面重新生成恢复码或更换验证器；相关操作都会撤销其他管理会话。

## 离线重置

只有同时丢失手机和全部恢复码时才需要离线重置。命令必须取得 `tls-dir` 的独占锁，因此应先停止正在运行的 `umbrad`。

二进制或 systemd 部署：

```bash
sudo systemctl stop umbrad
sudo umbrad -reset-2fa -tls-dir /var/lib/umbra
sudo systemctl start umbrad
```

Docker Compose 部署：

```bash
docker compose -f deploy/compose.gate.yml stop umbrad
docker compose -f deploy/compose.gate.yml run --rm umbrad \
  -reset-2fa -tls-dir /var/lib/umbra
docker compose -f deploy/compose.gate.yml up -d umbrad
```

重置会保留管理员口令，清除原 TOTP 绑定、恢复码并撤销全部管理会话。重启后可直接使用管理员口令登录，并在 **设置 → 密码** 中重新开启 2FA。

## 环境变量说明

| 配置                                   | 行为                                                                  |
| -------------------------------------- | --------------------------------------------------------------------- |
| `UMBRA_2FA`（已废弃）                  | 不再控制 2FA 开关，若存在仅在启动日志中打印废弃提示                   |
| `UMBRA_LOGIN=off`                      | 跳过整个控制台认证，仅用于受控开发或预览环境                          |
| 设置 `GROK_AGENT` 或 `GROK_PROJECT_ID` | 同样跳过整个控制台认证，仅用于预览环境                                |

## 备份与安全边界

- 备份整个 `-tls-dir`，不要只备份证书文件。
- `control.json` 包含管理员口令哈希、TOTP 对称密钥和恢复码哈希；泄露 `tls-dir` 等同于泄露 TOTP 密钥，并允许离线猜测管理员口令。
- 不要把 `tls-dir`、二维码、TOTP 密钥或恢复码提交到 Git 或发送给不可信第三方。
- TOTP 能抵御密码泄露、撞库和普通暴力破解，但不能抵御实时钓鱼代理。输入验证码前应确认控制台地址和 TLS。
