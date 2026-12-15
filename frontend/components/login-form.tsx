"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function LoginForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    const data = new FormData(event.currentTarget);
    if (codeSent && data.get("password") !== data.get("confirmPassword")) {
      setError("Passwords do not match."); setBusy(false); return;
    }
    try {
      const response = await fetch(codeSent ? "/api/auth/password-reset/complete" : "/api/auth/password-reset/request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(codeSent ? { email, code: data.get("code"), password: data.get("password") } : { email }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Password reset failed");
      setNotice(result.message);
      if (codeSent) { setReset(false); setCodeSent(false); }
      else setCodeSent(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Password reset failed"); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not log in");
      let safeNext = "";
      if (nextPath.trim()) {
        try {
          const destination = new URL(nextPath, window.location.origin);
          if (destination.origin === window.location.origin) safeNext = `${destination.pathname}${destination.search}${destination.hash}`;
        } catch {
          safeNext = "";
        }
      }
      router.replace(safeNext || (result.user.role === "ADMIN" ? "/admin" : "/student"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not log in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-screen">
      <section className="login-card">
        <div className="brand" style={{ padding: 0, color: "var(--ink)" }}>
          <div className="brand-mark">C</div><span>Campus</span>
        </div>
        <h1>{reset ? "Reset student password" : "Welcome back"}</h1>
        <p>{reset ? "Enter your registered student email to receive a code." : "Sign in with your registered campus account to continue."}</p>
        {notice && <div role="status" className="alert alert-success">{notice}</div>}
        {reset ? <form onSubmit={resetPassword}>
          <label className="field">Email address<input className="input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} disabled={codeSent} required /></label>
          {codeSent && <>
            <label className="field">8-digit code<input className="input" name="code" inputMode="numeric" pattern="[0-9]{8}" autoComplete="one-time-code" required /></label>
            <label className="field">New password<input className="input" type="password" name="password" minLength={10} maxLength={72} autoComplete="new-password" required /></label>
            <label className="field">Confirm password<input className="input" type="password" name="confirmPassword" minLength={10} maxLength={72} autoComplete="new-password" required /></label>
          </>}
          {error && <div role="alert" className="alert alert-error">{error}</div>}
          <button className="button button-primary button-block" disabled={busy}>{busy ? "Please wait..." : codeSent ? "Set password" : "Send code"}</button>
        </form> : <form onSubmit={submit}>
          <label className="field">Email address<input className="input" type="email" name="email" defaultValue={email} autoComplete="username" required /></label>
          <label className="field">Password<input className="input" type="password" name="password" autoComplete="current-password" required /></label>
          {error && <div role="alert" className="alert alert-error">{error}</div>}
          <button className="button button-primary button-block" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        </form>}
        <button type="button" className="button" style={{ marginTop: 12 }} onClick={() => { setReset(!reset); setCodeSent(false); setError(""); setNotice(""); }}>{reset ? "Back to sign in" : "Forgot password?"}</button>
        <p style={{ margin: "20px 0 0", fontSize: 11 }}>Sign in with your registered email and password.</p>
      </section>
    </main>
  );
}
