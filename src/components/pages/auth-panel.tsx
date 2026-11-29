"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n";
import { authErrorMessage } from "@/lib/umbra/auth-error";
import {
  changeOwnerPassword,
  confirmTwoFactorEnrollment,
  disableTwoFactor,
  enableTwoFactor,
  getOwnerStatus,
  getTwoFactorEnrollment,
  regenerateRecoveryCodes,
  replaceTwoFactor,
  type TwoFactorEnrollment,
} from "@/lib/umbra/api";
import { copyText, downloadRecoveryCodes } from "@/lib/umbra/recovery-file";

export function AuthPanel() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const owner = useQuery({ queryKey: ["umbra", "owner"], queryFn: () => getOwnerStatus() });
  const s = owner.data;

  if (!s) return null;
  if (!s.required) {
    return (
      <section className="rounded-xl bg-card p-5 shadow-card">
        <p className="text-xs font-medium text-pine">{t("auth.kicker")}</p>
        <h2 className="mt-1 text-base font-medium text-ink">{t("auth.passwordTitle")}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-stone">{t("auth.previewDisabled")}</p>
      </section>
    );
  }

  const twoFactorOn = Boolean(s.twoFactorConfigured);

  return (
    <section className="rounded-xl bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-pine">{t("auth.kicker")}</p>
          <h2 className="mt-1 text-base font-medium text-ink">
            {twoFactorOn ? t("auth.title") : t("auth.passwordTitle")}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-stone">
            {twoFactorOn ? t("auth.required") : t("auth.passwordOnly")}
          </p>
        </div>
        <span
          className={
            twoFactorOn
              ? "inline-flex items-center gap-1.5 rounded-full bg-live/10 px-2.5 py-1 text-xs font-medium text-live"
              : "inline-flex items-center gap-1.5 rounded-full bg-paper-2 px-2.5 py-1 text-xs font-medium text-stone"
          }
        >
          {twoFactorOn ? (
            <ShieldCheck className="size-3.5" aria-hidden="true" />
          ) : (
            <ShieldOff className="size-3.5" aria-hidden="true" />
          )}
          {t("auth.twoFactorTitle")} ·{" "}
          {twoFactorOn ? t("auth.statusEnabled") : t("auth.statusDisabled")}
        </span>
      </div>
      <div className="mt-5 grid gap-6 border-t border-line pt-5 lg:grid-cols-2">
        <PasswordForm
          needSecond={twoFactorOn}
          onDone={() => qc.invalidateQueries({ queryKey: ["umbra"] })}
        />
        {twoFactorOn ? (
          <TwoFactorManage
            remaining={s.recoveryRemaining ?? 0}
            onDone={() => qc.invalidateQueries({ queryKey: ["umbra"] })}
          />
        ) : (
          <TwoFactorEnable onDone={() => qc.invalidateQueries({ queryKey: ["umbra"] })} />
        )}
      </div>
    </section>
  );
}

function PasswordForm({ needSecond, onDone }: { needSecond: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [totp, setTotp] = useState("");
  const mut = useMutation({
    mutationFn: () =>
      changeOwnerPassword({
        data: { current, new: next, totp: needSecond ? totp : undefined },
      }),
    onSuccess: () => {
      toast.success(t("auth.passwordUpdated"));
      setCurrent("");
      setNext("");
      setTotp("");
      onDone();
    },
    onError: (e: Error) => toast.error(authErrorMessage(e, needSecond ? "totp" : "password")),
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (next.trim().length < 8 || mut.isPending) return;
        mut.mutate();
      }}
    >
      <h3 className="text-sm font-medium text-ink">{t("auth.changePassword")}</h3>
      <label className="flex flex-col gap-1.5">
        <Label>{t("auth.currentPassword")}</Label>
        <PasswordInput
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          required
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <Label>{t("auth.newPassword")}</Label>
        <PasswordInput
          autoComplete="new-password"
          minLength={8}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
          aria-describedby="password-rule"
          aria-invalid={next.length > 0 && next.length < 8}
        />
        <p id="password-rule" className="text-xs text-stone">
          {t("auth.passwordRule")}
        </p>
        {next.length > 0 && next.length < 8 ? (
          <p role="alert" className="text-xs text-rose">
            {t("login.errors.shortPassword")}
          </p>
        ) : null}
      </label>
      {needSecond ? (
        <label className="flex flex-col gap-1.5">
          <Label>{t("auth.currentCode")}</Label>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={totp}
            onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
          />
        </label>
      ) : null}
      <Button type="submit" variant="outline" disabled={mut.isPending || next.trim().length < 8}>
        {mut.isPending ? t("common.loading") : t("auth.updatePassword")}
      </Button>
    </form>
  );
}

function RecoveryCodeList({
  codes,
  onDone,
}: {
  codes: string[];
  onDone: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium text-ink">{t("auth.newCodes")}</h3>
      <p className="text-xs leading-relaxed text-stone">{t("login.saveCodesHint")}</p>
      <ul className="auth-recovery-codes font-mono text-ink">
        {codes.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => downloadRecoveryCodes(codes)}
        >
          {t("common.download")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              await copyText(codes.join("\n"));
              toast.success(t("common.copied"));
            } catch {
              toast.error(t("common.copyFailed"));
            }
          }}
        >
          {t("common.copy")}
        </Button>
        <Button type="button" size="sm" onClick={onDone}>
          {t("common.done")}
        </Button>
      </div>
    </div>
  );
}

function TwoFactorEnable({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [enroll, setEnroll] = useState<TwoFactorEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);

  const startEnable = useMutation({
    mutationFn: () => enableTwoFactor({ data: { password } }),
    onSuccess: async () => {
      const view = await getTwoFactorEnrollment();
      setEnroll(view);
      setCode("");
    },
    onError: (e: Error) => toast.error(authErrorMessage(e, "password")),
  });

  const confirm = useMutation({
    mutationFn: () => confirmTwoFactorEnrollment({ data: { code } }),
    onSuccess: (res) => {
      setEnroll(null);
      setCodes(res.recoveryCodes);
      setPassword("");
      setCode("");
      toast.success(t("auth.enabledToast"));
      onDone();
    },
    onError: (e: Error) => toast.error(authErrorMessage(e, "enrollment")),
  });

  if (codes) {
    return <RecoveryCodeList codes={codes} onDone={() => setCodes(null)} />;
  }

  if (enroll) {
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length !== 6 || confirm.isPending) return;
          confirm.mutate();
        }}
      >
        <h3 className="text-sm font-medium text-ink">{t("auth.scanEnable")}</h3>
        <p className="text-xs leading-relaxed text-stone">{t("login.enrollHint")}</p>
        {enroll.qrPng ? (
          <img
            alt={t("login.qrAlt")}
            className="size-40 rounded-md border border-line bg-white p-2"
            src={`data:image/png;base64,${enroll.qrPng}`}
          />
        ) : null}
        <details className="auth-secret mt-0">
          <summary>{t("login.manualSecret")}</summary>
          <p className="mt-2 break-all font-mono text-xs leading-relaxed text-ink">
            {enroll.secret}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={async () => {
              try {
                await copyText(enroll.secret);
                toast.success(t("login.secretCopied"));
              } catch {
                toast.error(t("login.copyFailed"));
              }
            }}
          >
            {t("login.copySecret")}
          </Button>
        </details>
        <label className="flex flex-col gap-1.5">
          <Label>{t("login.sixDigit")}</Label>
          <Input
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            required
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setEnroll(null);
              setCode("");
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={confirm.isPending || code.length !== 6}>
            {confirm.isPending ? t("common.loading") : t("auth.confirmEnable")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!password || startEnable.isPending) return;
        startEnable.mutate();
      }}
    >
      <h3 className="text-sm font-medium text-ink">{t("auth.twoFactorTitle")}</h3>
      <p className="text-xs leading-relaxed text-stone">{t("auth.enableHint")}</p>
      <label className="flex flex-col gap-1.5">
        <Label>{t("auth.currentPassword")}</Label>
        <PasswordInput
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      <div>
        <Button type="submit" disabled={!password || startEnable.isPending}>
          {startEnable.isPending ? t("common.loading") : t("auth.enableStart")}
        </Button>
      </div>
    </form>
  );
}

function TwoFactorManage({ remaining, onDone }: { remaining: number; onDone: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [recovery, setRecovery] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [enroll, setEnroll] = useState<TwoFactorEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [confirmDisable, setConfirmDisable] = useState(false);

  const factor = useRecovery ? "recovery" : "totp";
  const secondReady = useRecovery ? recovery.trim().length > 0 : totp.length === 6;
  const credsReady = password.length > 0 && secondReady;
  const payload = () => ({
    password,
    totp: useRecovery ? undefined : totp,
    recoveryCode: useRecovery ? recovery.trim() : undefined,
  });

  const regen = useMutation({
    mutationFn: () => regenerateRecoveryCodes({ data: payload() }),
    onSuccess: (res) => {
      setCodes(res.recoveryCodes);
      setPassword("");
      setTotp("");
      setRecovery("");
      toast.success(t("auth.codesReady"));
      onDone();
    },
    onError: (e: Error) => toast.error(authErrorMessage(e, factor)),
  });
  const startReplace = useMutation({
    mutationFn: () => replaceTwoFactor({ data: payload() }),
    onSuccess: async () => {
      const view = await getTwoFactorEnrollment();
      setEnroll(view);
      setCode("");
    },
    onError: (e: Error) => toast.error(authErrorMessage(e, factor)),
  });
  const disable = useMutation({
    mutationFn: () => disableTwoFactor({ data: payload() }),
    onSuccess: () => {
      setConfirmDisable(false);
      setPassword("");
      setTotp("");
      setRecovery("");
      toast.success(t("auth.disabledToast"));
      onDone();
    },
    onError: (e: Error) => {
      setConfirmDisable(false);
      toast.error(authErrorMessage(e, factor));
    },
  });
  const confirm = useMutation({
    mutationFn: () => confirmTwoFactorEnrollment({ data: { code } }),
    onSuccess: (res) => {
      setEnroll(null);
      setCodes(res.recoveryCodes);
      setPassword("");
      setTotp("");
      setRecovery("");
      toast.success(t("auth.replaced"));
      onDone();
    },
    onError: (e: Error) => toast.error(authErrorMessage(e, "enrollment")),
  });

  if (codes) {
    return <RecoveryCodeList codes={codes} onDone={() => setCodes(null)} />;
  }

  if (enroll) {
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length !== 6 || confirm.isPending) return;
          confirm.mutate();
        }}
      >
        <h3 className="text-sm font-medium text-ink">{t("auth.scanNew")}</h3>
        {enroll.qrPng ? (
          <img
            alt={t("login.qrAlt")}
            className="size-40 rounded-md border border-line bg-white p-2"
            src={`data:image/png;base64,${enroll.qrPng}`}
          />
        ) : null}
        <p className="break-all font-mono text-xs">{enroll.secret}</p>
        <Input
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          required
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setEnroll(null);
              setCode("");
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={confirm.isPending || code.length !== 6}>
            {confirm.isPending ? t("common.loading") : t("auth.confirmReplace")}
          </Button>
        </div>
      </form>
    );
  }

  const busy = regen.isPending || startReplace.isPending || disable.isPending;

  return (
    <>
      <form className="flex flex-col gap-3" onSubmit={(e) => e.preventDefault()}>
        <h3 className="text-sm font-medium text-ink">{t("auth.manageTitle")}</h3>
        <p className="text-xs leading-relaxed text-stone">
          {t("auth.manageHint", { n: remaining })}
        </p>
        <label className="flex flex-col gap-1.5">
          <Label>{t("login.password")}</Label>
          <PasswordInput
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {useRecovery ? (
          <label className="flex flex-col gap-1.5">
            <Label>{t("login.recovery")}</Label>
            <Input
              autoComplete="off"
              spellCheck={false}
              value={recovery}
              onChange={(e) => setRecovery(e.target.value)}
              required
            />
          </label>
        ) : (
          <label className="flex flex-col gap-1.5">
            <Label>{t("auth.currentCode")}</Label>
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              required
            />
          </label>
        )}
        <button
          type="button"
          className="self-start text-xs text-pine hover:underline"
          onClick={() => setUseRecovery((v) => !v)}
        >
          {useRecovery ? t("login.useTotp") : t("login.useRecovery")}
        </button>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!credsReady || busy}
            onClick={() => regen.mutate()}
          >
            {regen.isPending ? t("common.loading") : t("auth.regen")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!credsReady || busy}
            onClick={() => startReplace.mutate()}
          >
            {startReplace.isPending ? t("common.loading") : t("auth.replace")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-rose hover:bg-rose/10"
            disabled={!credsReady || busy}
            onClick={() => setConfirmDisable(true)}
          >
            {disable.isPending ? t("common.loading") : t("auth.disableButton")}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={confirmDisable}
        title={t("auth.disableConfirmTitle")}
        description={t("auth.disableConfirmBody")}
        confirmLabel={t("auth.disableConfirmAction")}
        danger
        pending={disable.isPending}
        onOpenChange={(open) => !open && setConfirmDisable(false)}
        onConfirm={() => disable.mutate()}
      />
    </>
  );
}
