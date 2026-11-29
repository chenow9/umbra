# Umbra console 2FA operations guide

The Umbra web console supports optional TOTP two-factor authentication (2FA). **2FA is off by default** and is stored as a persistent gateway setting in `-tls-dir/control.json`. You can enable, disable, or replace your authenticator directly in **Settings → Password** without using environment variables.

## Default behavior

- Fresh deployments only require setting an administrator password to enter the console.
- Once 2FA is enabled, normal login requires the password plus a six-digit TOTP code (or one unused recovery code).
- Standard TOTP apps such as 1Password, Google Authenticator, and Microsoft Authenticator are supported.
- TOTP depends on accurate clocks; keep time synchronization enabled on both the gateway and phone.
- Gateways upgraded from an older version with an already confirmed TOTP binding remain enabled and can disable 2FA anytime in **Settings → Password**.

## Enabling and disabling 2FA in Settings

1. Sign in to the console and open **Settings → Password**.
2. **Enable 2FA**: enter your current administrator password, click **Enable two-factor**, scan the QR code (or copy the secret), submit a valid six-digit code to confirm, and store the 10 one-time recovery codes offline. Canceling before confirmation leaves 2FA off.
3. **Disable 2FA**: enter your current administrator password plus a TOTP code (or recovery code), then click **Disable two-factor** and confirm. This clears the TOTP binding and recovery codes and signs out other sessions.
4. **Maintenance**: while enabled, you can regenerate recovery codes or replace the authenticator on the same page; these operations revoke other console sessions.

## Offline reset

Use an offline reset only if you lose both your phone and every recovery code. The command requires an exclusive lock on `tls-dir`, so stop `umbrad` first.

Binary or systemd deployment:

```bash
sudo systemctl stop umbrad
sudo umbrad -reset-2fa -tls-dir /var/lib/umbra
sudo systemctl start umbrad
```

Docker Compose deployment:

```bash
docker compose -f deploy/compose.gate.yml stop umbrad
docker compose -f deploy/compose.gate.yml run --rm umbrad \
  -reset-2fa -tls-dir /var/lib/umbra
docker compose -f deploy/compose.gate.yml up -d umbrad
```

The reset keeps the administrator password, clears the TOTP binding and recovery codes, and revokes all console sessions. After restarting, sign in with your password directly and re-enable 2FA in **Settings → Password** if desired.

## Environment variables

| Setting                               | Behavior                                                                                  |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| `UMBRA_2FA` (deprecated)              | No longer controls 2FA; logs a deprecation notice on startup if set                       |
| `UMBRA_LOGIN=off`                     | Skips all console authentication; only for controlled development or preview environments |
| `GROK_AGENT` or `GROK_PROJECT_ID` set | Also skips all console authentication; preview use only                                   |

## Backups and security boundaries

- Back up the complete `-tls-dir`, not only certificate files.
- `control.json` contains the administrator password hash, symmetric TOTP secret, and recovery-code hashes. Exposure of `tls-dir` reveals the TOTP secret and enables offline password guessing.
- Never commit or share `tls-dir`, QR codes, TOTP secrets, or recovery codes.
- TOTP protects against password disclosure, credential stuffing, and ordinary brute force, but not a real-time phishing proxy. Verify the console address and TLS before entering a code.
