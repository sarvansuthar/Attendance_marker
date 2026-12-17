"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type AttendanceSummary = {
  student: { name: string | null; email: string; studentNumber: string | null; department: string | null };
  overall: { attended: number; totalSessions: number; percentage: number };
  courses: Array<{ id: string; code: string; name: string; className: string; attended: number; totalSessions: number; percentage: number }>;
  history: Array<{ id: string; markedAt: string; classNumber: number; course: { code: string; name: string; className: string } }>;
};

export function StudentPortal() {
  const router = useRouter();
  const [data, setData] = useState<AttendanceSummary | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/student/attendance", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not load attendance");
    setData(result);
  }, []);

  useEffect(() => {
    fetch("/api/auth/me")
      .then(async (response) => {
        const result = await response.json();
        if (response.status === 401) {
          router.replace("/login");
          return null;
        }
        if (!response.ok) throw new Error(result.error ?? "Could not verify account");
        return result;
      })
      .then(async (result) => {
        if (!result) return;
        if (result.user.role !== "STUDENT") {
          router.replace("/admin");
          return;
        }
        await load();
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load student portal"));
  }, [load, router]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (!data) return <main className="login-screen"><div className="muted">{error || "Loading your attendance..."}</div></main>;
  const initials = (data.student.name || data.student.email).split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

  return (
    <div className="page-shell">
      <aside className="side-rail">
        <div className="brand"><div className="brand-mark">C</div><span>Campus</span></div>
        <div className="nav-label">STUDENT PORTAL</div>
        <div className="nav-link selected"><span style={{ fontSize: 17 }}>▦</span><span>My attendance</span></div>
        <div className="rail-bottom">Scan the QR code displayed by your instructor to record your attendance.</div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div><h1>My attendance</h1><p>Your enrolled courses and attendance history</p></div>
          <div className="profile-chip"><div className="avatar">{initials}</div><span>{data.student.name || data.student.email}</span><button className="button button-small" onClick={logout}>Sign out</button></div>
        </header>
        <div className="content-area">
          {error && <div role="alert" className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}
          <section className="card card-pad student-hero">
            <div><span className="eyebrow">STUDENT PROFILE</span><h2 style={{ margin: "8px 0 5px", fontSize: 20 }}>{data.student.name || data.student.email}</h2><span className="muted" style={{ fontSize: 12 }}>{[data.student.studentNumber, data.student.department, data.student.name && data.student.email].filter(Boolean).join(" · ")}</span></div>
            <div style={{ textAlign: "right" }}><span className="eyebrow">OVERALL ATTENDANCE</span><div style={{ color: "var(--forest)", fontWeight: 800, fontSize: 28, marginTop: 4 }}>{data.overall.percentage}%</div><span className="muted" style={{ fontSize: 11 }}>{data.overall.attended} of {data.overall.totalSessions} sessions</span></div>
          </section>

          <section style={{ marginTop: 22 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end", marginBottom: 12 }}>
              <div><h2 className="section-title">Enrolled courses</h2><p className="muted" style={{ fontSize: 11, margin: "5px 0 0" }}>Attendance is calculated from recorded sessions.</p></div>
              <button className="button button-small" onClick={() => void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not refresh"))}>Refresh</button>
            </div>
            <div className="course-grid">{data.courses.map((course) => <article className="card course-card" key={course.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span className="pill">{course.code}</span><strong style={{ color: "var(--forest)" }}>{course.percentage}%</strong></div>
              <h3 style={{ fontSize: 14, margin: "12px 0 5px" }}>{course.name}</h3>
              <p className="muted" style={{ fontSize: 11, margin: 0 }}>{course.className} · {course.attended}/{course.totalSessions} sessions</p>
              <div className="course-progress"><span style={{ width: `${course.percentage}%` }} /></div>
            </article>)}
              {data.courses.length === 0 && <div className="card card-pad muted" style={{ fontSize: 12 }}>You are not enrolled in any courses yet. Contact your administrator.</div>}
            </div>
          </section>

          <section className="card" style={{ marginTop: 22 }}>
            <div className="card-pad" style={{ borderBottom: "1px solid var(--line)" }}><h2 className="section-title">Attendance history</h2></div>
            <div className="table-wrap"><table className="data-table"><thead><tr><th>Course</th><th>Class</th><th>Status</th><th>Marked at</th></tr></thead>
              <tbody>{data.history.map((item) => <tr key={item.id}><td><strong>{item.course.code}</strong> — {item.course.name} · Class {item.classNumber}</td><td>{item.course.className}</td><td><span className="pill">Present</span></td><td>{new Date(item.markedAt).toLocaleString()}</td></tr>)}
                {!data.history.length && <tr><td colSpan={4} className="muted">No attendance has been recorded yet.</td></tr>}
              </tbody>
            </table></div>
          </section>

          <section className="card card-pad" style={{ marginTop: 20 }}>
            <span className="eyebrow">HOW TO CHECK IN</span>
            <p style={{ fontSize: 13, lineHeight: 1.65, marginBottom: 0 }}>Open your phone camera and point it at the instructor&apos;s live attendance QR code. Tap the link that appears. If you are not signed in, log in with your student account and the pending attendance request will resume automatically. QR codes refresh every 30 seconds.</p>
          </section>
        </div>
      </main>
    </div>
  );
}
