"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type State = { title: string; detail: string; error?: boolean };

export function ScanFlow({ token }: { token: string }) {
  const router = useRouter();
  const request = useRef<Promise<State> | null>(null);
  const [state, setState] = useState<State>({ title: "Checking QR code", detail: "Validating this attendance request securely." });

  useEffect(() => {
    let active = true;
    window.history.replaceState(null, "", "/attendance/scan");
    request.current ??= performScan(token, router);
    void request.current.then((nextState) => { if (active) setState(nextState); });
    return () => { active = false; };
  }, [router, token]);

  return (
    <main className="login-screen">
      <section className="scan-state">
        <div className="scan-mark">{state.error ? "!" : state.title === "Attendance recorded" ? "✓" : "C"}</div>
        <span className="eyebrow">CAMPUS ATTENDANCE</span>
        <h1 style={{ fontSize: 22, margin: "12px 0 8px" }}>{state.title}</h1>
        <p className={state.error ? "alert alert-error" : "muted"} style={{ fontSize: 13, lineHeight: 1.6 }}>{state.detail}</p>
        {(state.error || state.title === "Attendance recorded") && <a className="button button-primary" href="/student" style={{ marginTop: 16 }}>Student dashboard</a>}
      </section>
    </main>
  );
}

export function CompleteClaim() {
  const request = useRef<Promise<State> | null>(null);
  const [state, setState] = useState<State>({ title: "Finishing check-in", detail: "Verifying your pending attendance claim." });

  useEffect(() => {
    let active = true;
    request.current ??= performCompletion();
    void request.current.then((nextState) => { if (active) setState(nextState); });
    return () => { active = false; };
  }, []);

  return (
    <main className="login-screen">
      <section className="scan-state">
        <div className="scan-mark">{state.error ? "!" : state.title === "Attendance recorded" ? "✓" : "C"}</div>
        <span className="eyebrow">CAMPUS ATTENDANCE</span>
        <h1 style={{ fontSize: 22, margin: "12px 0 8px" }}>{state.title}</h1>
        <p className={state.error ? "alert alert-error" : "muted"} style={{ fontSize: 13, lineHeight: 1.6 }}>{state.detail}</p>
        {(state.error || state.title === "Attendance recorded") && <a className="button button-primary" href="/student" style={{ marginTop: 16 }}>Student dashboard</a>}
      </section>
    </main>
  );
}

async function performScan(token: string, router: ReturnType<typeof useRouter>): Promise<State> {
  try {
    if (!token) throw new Error("This QR code is missing its attendance token.");
    const response = await fetch("/api/attendance/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not validate QR code");
    if (result.requiresLogin) {
      router.replace(result.redirectTo);
      return { title: "Continue to sign in", detail: "Your scan is saved securely in this browser." };
    }
    if (result.recorded) return recordedState(result);
    return await performCompletion();
  } catch (reason) {
    return { title: "Could not check in", detail: reason instanceof Error ? reason.message : "Try scanning again.", error: true };
  }
}

async function performCompletion(): Promise<State> {
  try {
    const response = await fetch("/api/attendance/complete", { method: "POST" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not record attendance");
    return recordedState(result);
  } catch (reason) {
    return { title: "Could not check in", detail: reason instanceof Error ? reason.message : "Try scanning again.", error: true };
  }
}

function recordedState(result: { course: { code: string; name: string }; markedAt: string }): State {
  return { title: "Attendance recorded", detail: `${result.course.code} ${result.course.name} · ${new Date(result.markedAt).toLocaleString()}` };
}
