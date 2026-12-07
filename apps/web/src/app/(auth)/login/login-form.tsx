"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { GoogleButton } from "@/components/google-button";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";
import { safeNext as toSafeNext } from "@/lib/safe-next";
import { cleanTotpCode } from "@/lib/totp";

const LoginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});
type LoginValues = z.infer<typeof LoginSchema>;

export function LoginForm({
  googleEnabled,
  next,
  justReset,
}: {
  googleEnabled: boolean;
  next: string;
  justReset: boolean;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(LoginSchema) });

  // Only allow same-site redirects.
  const safeNext = toSafeNext(next, "/dashboard");

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    setUnverified(null);
    const { data, error } = await authClient.signIn.email({ ...values, callbackURL: safeNext });
    if (!error && data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setNeedsCode(true);
      return;
    }
    if (error) {
      if (error.code === "EMAIL_NOT_VERIFIED") {
        setUnverified(values.email);
      } else {
        setServerError("Wrong email or password");
      }
      return;
    }
    router.push(safeNext);
    router.refresh();
  });

  const signInWithPasskey = async () => {
    setServerError(null);
    setPasskeyBusy(true);
    const result = await authClient.signIn.passkey();
    setPasskeyBusy(false);
    if (result?.error) {
      // Closing the browser prompt is not an error worth showing.
      if (!/cancel|abort|not allowed/i.test(result.error.message ?? "")) {
        setServerError("That passkey did not work. Try again or use your password.");
      }
      return;
    }
    router.push(safeNext);
    router.refresh();
  };

  if (needsCode) {
    return (
      <SecondFactorStep
        onDone={() => {
          router.push(safeNext);
          router.refresh();
        }}
        onBack={() => setNeedsCode(false)}
      />
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {justReset ? <Alert tone="success">Password updated. Sign in with the new one.</Alert> : null}
      {serverError ? <Alert tone="error">{serverError}</Alert> : null}
      {unverified ? (
        <Alert tone="info" title="Verify your email first">
          We sent a link to {unverified}.{" "}
          <button
            type="button"
            className="font-medium underline"
            onClick={() =>
              authClient.sendVerificationEmail({ email: unverified, callbackURL: "/dashboard" })
            }
          >
            Send it again
          </button>
        </Alert>
      ) : null}
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...register("email")}
      />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <div className="-mt-2 text-right">
        <Link
          href="/forgot-password"
          className="text-sm text-zinc-600 hover:underline dark:text-zinc-400"
        >
          Forgot password?
        </Link>
      </div>
      <Button type="submit" loading={isSubmitting} className="w-full">
        Sign in
      </Button>
      <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-zinc-400">
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
        or
        <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
      </div>
      <Button
        type="button"
        variant="secondary"
        className="w-full"
        loading={passkeyBusy}
        onClick={() => void signInWithPasskey()}
      >
        <KeyRound className="size-4" aria-hidden /> Sign in with a passkey
      </Button>
      {googleEnabled ? <GoogleButton callbackURL={safeNext} /> : null}
    </form>
  );
}

/** Shown after a correct password when the account has two-factor on. */
function SecondFactorStep({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = useBackup
      ? await authClient.twoFactor.verifyBackupCode({ code: code.trim(), trustDevice })
      : await authClient.twoFactor.verifyTotp({ code, trustDevice });
    setBusy(false);
    if (err) {
      setError(
        err.status === 429
          ? "Too many tries. Wait a minute and try again."
          : useBackup
            ? "That backup code did not work. Each code works once."
            : "That code did not match. Try the newest one from your app.",
      );
      return;
    }
    onDone();
  };

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Alert tone="info" title="One more step">
        {useBackup
          ? "Enter one of the backup codes you saved when you set up two-factor."
          : "Enter the 6-digit code from your authenticator app."}
      </Alert>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Field
        key={useBackup ? "backup" : "totp"}
        label={useBackup ? "Backup code" : "Code"}
        name="code"
        inputMode={useBackup ? "text" : "numeric"}
        autoComplete="one-time-code"
        autoFocus
        className="font-mono tracking-widest"
        value={code}
        onChange={(e) => setCode(useBackup ? e.target.value : cleanTotpCode(e.target.value))}
      />
      <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
        <input
          type="checkbox"
          checked={trustDevice}
          onChange={(e) => setTrustDevice(e.target.checked)}
        />
        Don&apos;t ask again on this device for 30 days
      </label>
      <Button
        type="submit"
        loading={busy}
        disabled={useBackup ? code.trim().length < 6 : code.length !== 6}
        className="w-full"
      >
        Verify
      </Button>
      <div className="flex justify-between text-sm">
        <button
          type="button"
          className="text-zinc-600 hover:underline dark:text-zinc-400"
          onClick={onBack}
        >
          Back
        </button>
        <button
          type="button"
          className="text-zinc-600 hover:underline dark:text-zinc-400"
          onClick={() => {
            setUseBackup(!useBackup);
            setCode("");
            setError(null);
          }}
        >
          {useBackup ? "Use your authenticator app" : "Use a backup code"}
        </button>
      </div>
    </form>
  );
}
