"use client";

import { Copy, KeyRound, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { QrCode } from "@/components/qr-code";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { authClient, useSession } from "@/lib/auth-client";
import { cleanTotpCode, groupSecret, parseTotpUri } from "@/lib/totp";

const inputClass =
  "h-10 rounded-md border border-zinc-300 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900";

type Step =
  | { kind: "idle" }
  | { kind: "password"; purpose: "enable" | "disable" | "codes" }
  | { kind: "scan"; uri: string; backupCodes: string[] }
  | { kind: "codes"; backupCodes: string[] };

export function SecuritySettings() {
  return (
    <>
      <TwoFactorCard />
      <PasskeysCard />
    </>
  );
}

function TwoFactorCard() {
  const session = useSession();
  const enabled = session.data?.user.twoFactorEnabled === true;
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setStep({ kind: "idle" });
    setPassword("");
    setCode("");
    setError(null);
  };

  const submitPassword = async (purpose: "enable" | "disable" | "codes") => {
    setBusy(true);
    setError(null);
    if (purpose === "enable") {
      const { data, error: err } = await authClient.twoFactor.enable({ password });
      if (err || !data || data.method !== "totp") setError(err?.message ?? "Could not start setup");
      else setStep({ kind: "scan", uri: data.totpURI, backupCodes: data.backupCodes });
    } else if (purpose === "disable") {
      const { error: err } = await authClient.twoFactor.disable({ password });
      if (err) setError(err.message ?? "Could not turn two-factor off");
      else {
        reset();
        await session.refetch();
      }
    } else {
      const { data, error: err } = await authClient.twoFactor.generateBackupCodes({ password });
      if (err || !data) setError(err?.message ?? "Could not make new backup codes");
      else setStep({ kind: "codes", backupCodes: data.backupCodes });
    }
    setPassword("");
    setBusy(false);
  };

  const confirmCode = async (backupCodes: string[]) => {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.twoFactor.verifyTotp({ code });
    setBusy(false);
    if (err) {
      setError("That code did not match. Check the time on your phone and try the newest code.");
      return;
    }
    setCode("");
    setStep({ kind: "codes", backupCodes });
    await session.refetch();
  };

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-medium">
          <ShieldCheck className="size-4 text-zinc-400" aria-hidden /> Two-factor sign-in
        </h2>
        {enabled ? (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            On
          </span>
        ) : null}
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {enabled
          ? "Signing in with your password also asks for a code from your authenticator app."
          : "Ask for a code from an authenticator app (1Password, Google Authenticator, Authy…) after your password."}
      </p>
      {error ? <Alert tone="error">{error}</Alert> : null}

      {step.kind === "idle" ? (
        <div className="flex flex-wrap gap-2">
          {enabled ? (
            <>
              <Button
                variant="secondary"
                onClick={() => setStep({ kind: "password", purpose: "codes" })}
              >
                New backup codes
              </Button>
              <Button
                variant="ghost"
                onClick={() => setStep({ kind: "password", purpose: "disable" })}
              >
                Turn off
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              onClick={() => setStep({ kind: "password", purpose: "enable" })}
            >
              Set up two-factor
            </Button>
          )}
        </div>
      ) : null}

      {step.kind === "password" ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submitPassword(step.purpose);
          }}
        >
          <input
            type="password"
            autoComplete="current-password"
            className={inputClass}
            placeholder="Your password"
            aria-label="Your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
          />
          <div className="flex gap-2">
            <Button
              type="submit"
              variant={step.purpose === "disable" ? "danger" : "primary"}
              loading={busy}
              disabled={!password}
            >
              {step.purpose === "enable"
                ? "Continue"
                : step.purpose === "disable"
                  ? "Turn off two-factor"
                  : "Make new codes"}
            </Button>
            <Button type="button" variant="ghost" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {step.kind === "scan" ? (
        <ScanStep
          uri={step.uri}
          code={code}
          setCode={setCode}
          busy={busy}
          onConfirm={() => void confirmCode(step.backupCodes)}
          onCancel={reset}
        />
      ) : null}

      {step.kind === "codes" ? <BackupCodes codes={step.backupCodes} onDone={reset} /> : null}
    </Card>
  );
}

function ScanStep({
  uri,
  code,
  setCode,
  busy,
  onConfirm,
  onCancel,
}: {
  uri: string;
  code: string;
  setCode: (c: string) => void;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const parsed = parseTotpUri(uri);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm();
      }}
    >
      <p className="text-sm">Scan this with your authenticator app:</p>
      <QrCode value={uri} label="QR code for your authenticator app" />
      {parsed ? (
        <p className="text-xs text-zinc-500">
          Can&apos;t scan? Enter this key instead:{" "}
          <code className="select-all font-mono text-zinc-800 dark:text-zinc-200">
            {groupSecret(parsed.secret)}
          </code>
        </p>
      ) : null}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Then enter the 6-digit code it shows
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          className={`${inputClass} w-40 font-mono tracking-widest`}
          value={code}
          onChange={(e) => setCode(cleanTotpCode(e.target.value))}
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={code.length !== 6}>
          Turn on
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <Alert tone="info" title="Save your backup codes">
        Each code works once if you lose your phone. They will not be shown again.
      </Alert>
      <ul
        className="grid w-fit grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm"
        aria-label="Backup codes"
      >
        {codes.map((c) => (
          <li key={c} className="select-all">
            {c}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied(true));
          }}
        >
          <Copy className="size-4" aria-hidden /> {copied ? "Copied" : "Copy codes"}
        </Button>
        <Button onClick={onDone}>I saved them</Button>
      </div>
    </div>
  );
}

type Passkey = { id: string; name?: string | null | undefined; createdAt: Date | string };

function PasskeysCard() {
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // Server render assumes support; the browser answers after hydration (no mismatch).
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => "PublicKeyCredential" in window,
    () => true,
  );

  const fetchPasskeys = async () => {
    const { data, error: err } = await authClient.passkey.listUserPasskeys();
    return err ? { error: err.message ?? "Could not load passkeys" } : { passkeys: data ?? [] };
  };
  const load = async () => {
    const result = await fetchPasskeys();
    if (result.error) setError(result.error);
    else if (result.passkeys) setPasskeys(result.passkeys);
  };
  useEffect(() => {
    let cancelled = false;
    void fetchPasskeys().then((result) => {
      if (cancelled) return;
      if (result.error) setError(result.error);
      else if (result.passkeys) setPasskeys(result.passkeys);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const add = async () => {
    setBusy("add");
    setError(null);
    const result = await authClient.passkey.addPasskey({ name: defaultPasskeyName() });
    // Closing the browser prompt is not an error worth showing.
    if (result?.error && !/cancel|abort|not allowed/i.test(result.error.message ?? "")) {
      setError(result.error.message ?? "Could not add the passkey");
    }
    await load();
    setBusy(null);
  };

  const remove = async (id: string) => {
    setBusy(id);
    setError(null);
    const { error: err } = await authClient.passkey.deletePasskey({ id });
    if (err) setError(err.message ?? "Could not remove the passkey");
    await load();
    setBusy(null);
  };

  const rename = async () => {
    if (!renaming) return;
    setBusy(renaming.id);
    const { error: err } = await authClient.passkey.updatePasskey({
      id: renaming.id,
      name: renaming.name.trim() || "Passkey",
    });
    if (err) setError(err.message ?? "Could not rename the passkey");
    setRenaming(null);
    await load();
    setBusy(null);
  };

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-medium">
          <KeyRound className="size-4 text-zinc-400" aria-hidden /> Passkeys
        </h2>
        {supported ? (
          <Button size="sm" variant="secondary" loading={busy === "add"} onClick={add}>
            Add a passkey
          </Button>
        ) : null}
      </div>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Sign in with Face ID, Touch ID, Windows Hello or a security key instead of a password.
      </p>
      {!supported ? (
        <p className="text-sm text-zinc-500">This browser does not support passkeys.</p>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {passkeys === null ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : passkeys.length === 0 ? (
        <p className="text-sm text-zinc-500">No passkeys yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {passkeys.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              {renaming?.id === p.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void rename();
                  }}
                >
                  <input
                    className={`${inputClass} flex-1`}
                    aria-label="Passkey name"
                    maxLength={60}
                    value={renaming.name}
                    onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                    autoFocus
                  />
                  <Button size="sm" type="submit" loading={busy === p.id}>
                    Save
                  </Button>
                </form>
              ) : (
                <>
                  <span>
                    {p.name || "Passkey"}
                    <span className="block text-xs text-zinc-500">
                      Added {new Date(p.createdAt).toLocaleDateString()}
                    </span>
                  </span>
                  <span className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Rename ${p.name || "passkey"}`}
                      onClick={() => setRenaming({ id: p.id, name: p.name ?? "" })}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove ${p.name || "passkey"}`}
                      loading={busy === p.id}
                      onClick={() => void remove(p.id)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const noopSubscribe = () => () => {};

/** "Chrome on macOS"-style label so a new passkey is recognisable in the list. */
function defaultPasskeyName(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua)
    ? "iPhone"
    : /Mac OS X/.test(ua)
      ? "Mac"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : "this device";
  return `Passkey on ${os}`;
}
