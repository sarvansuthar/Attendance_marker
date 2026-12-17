"use client";

import { QRCodeSVG } from "qrcode.react";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

type Student = {
  id: string;
  studentNumber: string | null;
  department: string | null;
  user: { id: string; name: string | null; email: string };
  enrollments?: Array<{ course: { id: string; code: string; name: string; className: string } }>;
};
type Course = {
  id: string;
  code: string;
  name: string;
  className: string;
  _count?: { enrollments: number; sessions: number };
  sessions?: Array<{ id: string; startedAt: string }>;
};
type Session = {
  id: string;
  classNumber: number;
  status: "PLANNED" | "ACTIVE" | "ENDED";
  startedAt: string;
  course: { id: string; code: string; name: string; className: string };
  _count: { records: number };
};
type ClassSession = { id: string; classNumber: number; status: Session["status"]; startedAt: string; _count: { records: number } };
type AttendanceRecord = { id: string; studentNumber: string; name: string; email: string; markedAt: string };

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Request failed");
  return result as T;
}

export function AdminPortal() {
  const router = useRouter();
  const [tab, setTab] = useState<"overview" | "students" | "courses">("overview");
  const [dashboard, setDashboard] = useState<{ totalStudents: number; activeSessions: number; totalCourses: number; attendanceToday: number; attendanceRateToday: number; sessions: Session[]; recentSessions: Session[] } | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedSession, setSelectedSession] = useState("");
  const [classCourseId, setClassCourseId] = useState("");
  const [classSessions, setClassSessions] = useState<ClassSession[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [qr, setQr] = useState<{ url: string; expiresAt: string } | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);

  const loadDashboard = useCallback(async () => {
    const data = await requestJson<NonNullable<typeof dashboard>>("/api/admin/dashboard", { cache: "no-store" });
    setDashboard(data);
    setSelectedSession((current) => current && data.sessions.some((session) => session.id === current)
      ? current
      : data.sessions[0]?.id ?? "");
  }, []);

  const loadManagementData = useCallback(async () => {
    const [courseResult, studentResult] = await Promise.all([
      requestJson<{ courses: Course[] }>("/api/admin/courses"),
      requestJson<{ students: Student[] }>("/api/admin/students"),
    ]);
    setCourses(courseResult.courses);
    setStudents(studentResult.students);
  }, []);

  const loadClasses = useCallback(async (courseId: string) => {
    if (!courseId) { setClassSessions([]); setSelectedClassId(""); return; }
    const data = await requestJson<{ sessions: ClassSession[] }>(`/api/sessions?courseId=${encodeURIComponent(courseId)}`, { cache: "no-store" });
    setClassSessions(data.sessions);
    setSelectedClassId((current) => data.sessions.some((session) => session.id === current) ? current : data.sessions[0]?.id ?? "");
  }, []);

  useEffect(() => {
    let active = true;
    if (!classCourseId) { setClassSessions([]); setSelectedClassId(""); return; }
    setClassSessions([]);
    setSelectedClassId("");
    requestJson<{ sessions: ClassSession[] }>(`/api/sessions?courseId=${encodeURIComponent(classCourseId)}`, { cache: "no-store" })
      .then((data) => { if (active) { setClassSessions(data.sessions); setSelectedClassId(data.sessions[0]?.id ?? ""); } })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load classes"); });
    return () => { active = false; };
  }, [classCourseId]);

  useEffect(() => {
    let active = true;
    let authenticated = false;
    let dashboardLoading = false;
    const refreshDashboard = async () => {
      if (!active || !authenticated || dashboardLoading || document.visibilityState !== "visible") return;
      dashboardLoading = true;
      try { await loadDashboard(); }
      catch (reason) { if (active) setError(reason instanceof Error ? reason.message : "Could not refresh dashboard"); }
      finally { dashboardLoading = false; }
    };
    fetch("/api/auth/me")
      .then(async (response) => {
        const result = await response.json();
        if (response.status === 401) {
          router.replace("/login");
          return null;
        }
        if (!response.ok) throw new Error(result.error ?? "Could not verify account");
        return result as { user: { role: string } };
      })
      .then(async (result) => {
        if (!result) return;
        const { user } = result;
        if (user.role !== "ADMIN") {
          router.replace("/student");
          return;
        }
        authenticated = true;
        await Promise.all([refreshDashboard(), loadManagementData()]);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load admin portal"))
      .finally(() => { if (active) setBusy(false); });
    const refresh = window.setInterval(() => void refreshDashboard(), 10_000);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") void refreshDashboard(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { active = false; window.clearInterval(refresh); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [loadDashboard, loadManagementData, router]);

  useEffect(() => {
    if (!selectedSession || tab !== "overview") {
      setQr(null);
      setAttendance([]);
      return;
    }
    setQr(null);
    setAttendance([]);
    setSeconds(0);
    let active = true;
    let qrLoading = false;
    let attendanceLoading = false;
    let qrExpiresAt = 0;
    let nextQrAttemptAt = 0;
    const loadQr = async () => {
      if (qrLoading || document.visibilityState !== "visible" || Date.now() < nextQrAttemptAt) return;
      qrLoading = true;
      try {
        const data = await requestJson<{ url: string; expiresAt: string }>(`/api/sessions/${selectedSession}/qr`, { cache: "no-store" });
        if (active) {
          qrExpiresAt = new Date(data.expiresAt).getTime();
          setQr(data);
          setSeconds(Math.max(0, Math.ceil((qrExpiresAt - Date.now()) / 1000)));
        }
      } catch (reason) {
        nextQrAttemptAt = Date.now() + 5_000;
        if (active) setError(reason instanceof Error ? reason.message : "Could not refresh QR code");
      } finally {
        qrLoading = false;
      }
    };
    const loadAttendance = async () => {
      if (attendanceLoading || document.visibilityState !== "visible") return;
      attendanceLoading = true;
      try {
        const data = await requestJson<{ records: AttendanceRecord[] }>(`/api/admin/attendance/${selectedSession}`, { cache: "no-store" });
        if (active) setAttendance(data.records);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not refresh attendance");
      } finally {
        attendanceLoading = false;
      }
    };
    void loadQr();
    void loadAttendance();
    const timer = window.setInterval(() => {
      const remaining = qrExpiresAt ? Math.max(0, Math.ceil((qrExpiresAt - Date.now()) / 1000)) : 0;
      setSeconds(remaining);
      if (!qrExpiresAt || Date.now() >= qrExpiresAt) void loadQr();
    }, 1000);
    const attendanceTimer = window.setInterval(() => void loadAttendance(), 5_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") { void loadQr(); void loadAttendance(); }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { active = false; window.clearInterval(timer); window.clearInterval(attendanceTimer); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [selectedSession, tab]);

  const activeSessions = dashboard?.sessions ?? [];
  const sessionById = useMemo(() => new Map(activeSessions.map((session) => [session.id, session])), [activeSessions]);

  async function createClass() {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await requestJson<{ session: ClassSession }>("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId: classCourseId }),
      });
      await Promise.all([loadClasses(classCourseId), loadDashboard()]);
      setSelectedClassId(result.session.id);
      setNotice(`Class ${result.session.classNumber} created. Start attendance when you are ready.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create class");
    } finally { setBusy(false); }
  }

  async function startSession() {
    setBusy(true); setError(""); setNotice("");
    try {
      await requestJson("/api/sessions/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: selectedClassId }),
      });
      await Promise.all([loadDashboard(), loadClasses(classCourseId)]);
      setSelectedSession(selectedClassId);
      setNotice("Attendance started. Earlier check-ins for this class are preserved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start attendance");
    } finally { setBusy(false); }
  }

  async function endSession(sessionId: string) {
    setError(""); setNotice("");
    try {
      await requestJson("/api/sessions/end", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      setSelectedSession("");
      setQr(null);
      await loadDashboard();
      if (classCourseId) await loadClasses(classCourseId);
      setNotice("Attendance session ended.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not end session");
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  async function saveStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError(""); setNotice("");
    const form = new FormData(formElement);
    const payload: Record<string, string> = {
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
    };
    try {
      await requestJson(editingStudent ? `/api/admin/students/${editingStudent.id}` : "/api/admin/students", {
        method: editingStudent ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setEditingStudent(null);
      formElement.reset();
      await loadManagementData();
      if (dashboard) await loadDashboard();
      setNotice(editingStudent ? "Student updated." : "Student added.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save student");
    }
  }

  async function removeStudent(student: Student) {
    if (!window.confirm(`Delete ${student.user.email}? Their attendance records will also be removed.`)) return;
    try {
      await requestJson(`/api/admin/students/${student.id}`, { method: "DELETE" });
      await loadManagementData();
      await loadDashboard();
      setNotice("Student deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete student");
    }
  }

  async function importStudents(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError(""); setNotice("");
    const file = (new FormData(formElement).get("file") as File | null);
    if (!file || file.size > 1_000_000) { setError("Choose a CSV or XLSX file no larger than 1 MB."); return; }
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/admin/students/import", {
        method: "POST",
        body,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Import failed");
      setNotice(`Imported ${result.imported} student(s); ${result.failed} row(s) need attention.${result.failed ? ` ${result.results.filter((row: { status: string }) => row.status === "error").map((row: { row: number; message: string }) => `Row ${row.row}: ${row.message}`).join("; ")}` : ""}`);
      await loadManagementData();
      await loadDashboard();
      formElement.reset();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not import students");
    }
  }

  async function saveCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError(""); setNotice("");
    const form = new FormData(formElement);
    const payload = {
      code: String(form.get("code") ?? ""),
      name: String(form.get("name") ?? ""),
      className: String(form.get("className") ?? ""),
      studentIds: form.getAll("studentIds").map(String),
    };
    try {
      await requestJson(editingCourse ? `/api/admin/courses/${editingCourse.id}` : "/api/admin/courses", {
        method: editingCourse ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setEditingCourse(null);
      formElement.reset();
      await loadManagementData();
      await loadDashboard();
      setNotice(editingCourse ? "Course updated." : "Course created.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save course");
    }
  }

  async function removeCourse(course: Course) {
    if (!window.confirm(`Delete ${course.code} — ${course.className}?`)) return;
    try {
      await requestJson(`/api/admin/courses/${course.id}`, { method: "DELETE" });
      await loadManagementData();
      await loadDashboard();
      setNotice("Course deleted.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not delete course");
    }
  }

  const selectedCourse = editingCourse;
  const active = sessionById.get(selectedSession);

  return (
    <div className="page-shell">
      <aside className="side-rail">
        <div className="brand"><div className="brand-mark">C</div><span>Campus</span></div>
        <div className="nav-label">ADMIN PORTAL</div>
        {([
          ["overview", "▦", "Overview"],
          ["students", "♙", "Students"],
          ["courses", "▤", "Courses & classes"],
        ] as const).map(([key, icon, label]) => (
          <button key={key} className={`nav-link ${tab === key ? "selected" : ""}`} onClick={() => setTab(key)}>
            <span style={{ fontSize: 17 }}>{icon}</span><span>{label}</span>
          </button>
        ))}
        <div className="rail-bottom">Attendance data is stored securely in your campus database.</div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div><h1>{tab === "overview" ? "Attendance overview" : tab === "students" ? "Student records" : "Courses & classes"}</h1><p>Admin portal · Live database</p></div>
          <div className="profile-chip"><div className="avatar">A</div><span>Administrator</span><button className="button button-small" onClick={logout}>Sign out</button></div>
        </header>
        <div className="content-area">
          {error && <div role="alert" className="alert alert-error" style={{ marginBottom: 14 }}>{error}<button onClick={() => setError("")} style={{ float: "right", border: 0, background: "transparent" }}>×</button></div>}
          {notice && <div role="status" className="alert alert-success" style={{ marginBottom: 14 }}>{notice}<button onClick={() => setNotice("")} style={{ float: "right", border: 0, background: "transparent" }}>×</button></div>}

          {tab === "overview" && (
            <>
              <div className="metric-grid">
                <Metric label="Total students" value={dashboard?.totalStudents ?? "—"} />
                <Metric label="Active sessions" value={dashboard?.activeSessions ?? "—"} />
                <Metric label="Courses & classes" value={dashboard?.totalCourses ?? "—"} />
                <Metric label="Check-ins today" value={dashboard?.attendanceToday ?? "—"} />
                <Metric label="Attendance rate today" value={dashboard ? `${dashboard.attendanceRateToday}%` : "—"} />
              </div>
              <section className="card card-pad" style={{ marginBottom: 18 }}>
                <h2 className="section-title">Classes and attendance</h2>
                <p className="muted" style={{ fontSize: 12 }}>Create a numbered class, then start or reopen attendance for that class. Previous check-ins stay in the same record.</p>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
                  <label className="field">Course and section
                    <select className="select" value={classCourseId} onChange={(event) => setClassCourseId(event.target.value)}>
                      <option value="">Select a course</option>
                      {courses.map((course) => <option key={course.id} value={course.id}>{course.code} · {course.className}</option>)}
                    </select>
                  </label>
                  <button type="button" className="button" disabled={busy || !classCourseId} onClick={() => void createClass()}>Add class</button>
                  <label className="field">Class
                    <select className="select" value={selectedClassId} onChange={(event) => setSelectedClassId(event.target.value)} disabled={!classSessions.length}>
                      {!classSessions.length && <option value="">No classes yet</option>}
                      {classSessions.map((session) => <option key={session.id} value={session.id}>Class {session.classNumber} · {session.status.toLowerCase()} · {session._count.records} present</option>)}
                    </select>
                  </label>
                  <button type="button" className="button button-primary" disabled={busy || !selectedClassId || classSessions.find((session) => session.id === selectedClassId)?.status === "ACTIVE"} onClick={() => void startSession()}>Start / reopen attendance</button>
                </div>
              </section>
              <div className="qr-layout">
                <section className="card">
                  <div className="card-pad">
                    <span className="eyebrow">ATTENDANCE SESSION</span>
                    <h2 className="section-title" style={{ margin: "8px 0 16px" }}>{active ? `${active.course.code} · ${active.course.className} · Class ${active.classNumber}` : "No active attendance"}</h2>
                    {activeSessions.length > 0 && (
                      <label className="field" style={{ marginBottom: 15 }}>Active session
                        <select className="select" value={selectedSession} onChange={(event) => setSelectedSession(event.target.value)}>
                          {activeSessions.map((session) => <option key={session.id} value={session.id}>{session.course.code} — {session.course.className} · Class {session.classNumber}</option>)}
                        </select>
                      </label>
                    )}
                    {active && <div className="alert alert-success" style={{ marginBottom: 16 }}>Class started {new Date(active.startedAt).toLocaleString()}</div>}
                    {active && <button className="button button-danger" onClick={() => void endSession(active.id)} style={{ width: "100%" }}>End session</button>}
                  </div>
                  {active && (
                    <div className="qr-panel" style={{ borderTop: "1px solid var(--line)" }}>
                      <div className="eyebrow">SCAN TO MARK ATTENDANCE</div>
                      {qr && seconds > 0 ? <><div className="qr-code"><QRCodeSVG value={qr.url} size={210} level="H" /></div><div className="countdown">Refreshes in {seconds}s</div></> : <div className="muted" role="status">Refreshing QR code…</div>}
                      <p className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>Students can scan with their phone camera. The signed QR expires every 30 seconds.</p>
                    </div>
                  )}
                </section>
                <section className="card">
                  <div className="card-pad" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                    <div><h2 className="section-title">Live attendance</h2><p className="muted" style={{ fontSize: 11, margin: "5px 0 0" }}>{active ? `${attendance.length} checked in` : "No active session selected"}</p></div>
                    {active && <div style={{ display: "flex", gap: 6 }}>
                      <a className="button button-small" href={`/api/admin/export/${active.id}?format=csv`}>CSV</a>
                      <a className="button button-small" href={`/api/admin/export/${active.id}?format=xlsx`}>Excel</a>
                    </div>}
                  </div>
                  {active ? <AttendanceTable records={attendance} /> : <p className="muted" style={{ padding: 22, fontSize: 12 }}>Start a session to see check-ins as they arrive.</p>}
                </section>
              </div>
              <section className="card" style={{ marginTop: 18 }}>
                <div className="card-pad"><h2 className="section-title">Recent sessions</h2><p className="muted" style={{ fontSize: 11 }}>Export attendance reports from active and ended sessions.</p></div>
                <div className="table-wrap">
                  <table className="data-table"><thead><tr><th>Course</th><th>Section</th><th>Class</th><th>Date</th><th>Status</th><th>Present</th><th>Exports</th></tr></thead>
                    <tbody>{(dashboard?.recentSessions ?? []).map((session) => <tr key={session.id}>
                      <td><strong>{session.course.code}</strong> — {session.course.name}</td><td>{session.course.className}</td><td>{session.classNumber}</td>
                      <td>{session.status === "PLANNED" ? "Not started" : new Date(session.startedAt).toLocaleString()}</td><td><span className={`pill ${session.status === "ENDED" ? "pill-gray" : ""}`}>{session.status}</span></td>
                      <td>{session._count.records}</td><td><a className="button button-small" href={`/api/admin/export/${session.id}?format=csv`}>CSV</a>{" "}<a className="button button-small" href={`/api/admin/export/${session.id}?format=xlsx`}>Excel</a></td>
                    </tr>)}
                    {!dashboard?.recentSessions.length && <tr><td colSpan={7} className="muted">No attendance sessions have been created.</td></tr>}</tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {tab === "students" && (
            <>
              <div className="qr-layout" style={{ gridTemplateColumns: "minmax(280px, 360px) minmax(0, 1fr)" }}>
                <section className="card card-pad">
                  <h2 className="section-title">{editingStudent ? "Edit student" : "Add a student"}</h2>
                  <p className="muted" style={{ fontSize: 11 }}>Add student names and emails here, then select them in the Courses tab.</p>
                  <form onSubmit={saveStudent} key={editingStudent?.id ?? "new-student"} className="form-grid">
                    <label className="field">Full name<input className="input" name="name" defaultValue={editingStudent?.user.name ?? ""} required /></label>
                    <label className="field">Email<input className="input" name="email" type="email" defaultValue={editingStudent?.user.email} required /></label>
                    <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8 }}><button className="button button-primary">{editingStudent ? "Save changes" : "Add student"}</button>{editingStudent && <button type="button" className="button" onClick={() => setEditingStudent(null)}>Cancel</button>}</div>
                  </form>
                  <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "22px 0" }} />
                  <h3 className="section-title" style={{ fontSize: 13 }}>Import from CSV or Excel</h3>
                  <p className="muted" style={{ fontSize: 11 }}>Use columns headed name and email.</p>
                  <form onSubmit={importStudents} style={{ display: "grid", gap: 10 }}>
                    <input className="input" type="file" name="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
                    <button className="button">Import students</button>
                  </form>
                </section>
                <section className="card"><div className="card-pad"><h2 className="section-title">Students <span className="muted" style={{ fontWeight: 400 }}>({students.length})</span></h2></div>
                  <div className="table-wrap"><table className="data-table"><thead><tr><th>Student</th><th>Student number</th><th>Department</th><th>Courses</th><th>Manage</th></tr></thead>
                    <tbody>{students.map((student) => <tr key={student.id}>
                      <td><strong>{student.user.name || student.user.email}</strong>{student.user.name && <div className="muted" style={{ fontSize: 10, marginTop: 3 }}>{student.user.email}</div>}</td><td>{student.studentNumber || "—"}</td><td>{student.department || "—"}</td>
                      <td>{student.enrollments?.length ?? 0}</td><td><div style={{ display: "flex", gap: 5 }}><button className="button button-small" onClick={() => setEditingStudent(student)}>Edit</button><button className="button button-small button-danger" onClick={() => void removeStudent(student)}>Delete</button></div></td>
                    </tr>)}{students.length === 0 && <tr><td colSpan={5} className="muted">No student accounts yet.</td></tr>}</tbody>
                  </table></div>
                </section>
              </div>
            </>
          )}

          {tab === "courses" && (
            <div className="qr-layout" style={{ gridTemplateColumns: "minmax(280px, 360px) minmax(0, 1fr)" }}>
              <section className="card card-pad">
                <h2 className="section-title">{selectedCourse ? "Edit course" : "Create a course"}</h2>
                <p className="muted" style={{ fontSize: 11 }}>Choose which student accounts are enrolled in this class.</p>
                <form onSubmit={saveCourse} key={selectedCourse?.id ?? "new-course"} className="form-grid">
                  <label className="field">Course code<input className="input" name="code" defaultValue={selectedCourse?.code} required /></label>
                  <label className="field">Course name<input className="input" name="name" defaultValue={selectedCourse?.name} required /></label>
                  <label className="field" style={{ gridColumn: "1 / -1" }}>Class / section<input className="input" name="className" defaultValue={selectedCourse?.className} placeholder="CSE - 3A" required /></label>
                  <label className="field" style={{ gridColumn: "1 / -1" }}>Enrolled students
                    <select className="select" name="studentIds" multiple size={7} defaultValue={selectedCourse ? students.filter((student) => student.enrollments?.some((enrollment) => enrollment.course.id === selectedCourse.id)).map((student) => student.id) : []}>
                      {students.map((student) => <option key={student.id} value={student.id}>{student.user.email}</option>)}
                    </select>
                    <small className="muted" style={{ fontWeight: 400 }}>Use Ctrl/Cmd to select multiple students.</small>
                  </label>
                  <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8 }}><button className="button button-primary">{selectedCourse ? "Save course" : "Create course"}</button>{selectedCourse && <button type="button" className="button" onClick={() => setEditingCourse(null)}>Cancel</button>}</div>
                </form>
              </section>
              <section className="card"><div className="card-pad"><h2 className="section-title">Courses and classes</h2></div>
                <div className="table-wrap"><table className="data-table"><thead><tr><th>Course</th><th>Class</th><th>Students</th><th>Sessions</th><th>Manage</th></tr></thead>
                  <tbody>{courses.map((course) => <tr key={course.id}>
                    <td><strong>{course.code}</strong><div className="muted" style={{ fontSize: 10, marginTop: 3 }}>{course.name}</div></td><td>{course.className}</td><td>{course._count?.enrollments ?? 0}</td><td>{course._count?.sessions ?? 0}</td>
                    <td><div style={{ display: "flex", gap: 5 }}><button className="button button-small" onClick={() => setEditingCourse(course)}>Edit</button><button className="button button-small button-danger" onClick={() => void removeCourse(course)}>Delete</button></div></td>
                  </tr>)}{courses.length === 0 && <tr><td colSpan={5} className="muted">No courses created yet.</td></tr>}</tbody>
                </table></div>
              </section>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="metric-card"><span>{label}</span><strong>{value}</strong><small>Updated from live records</small></div>;
}

function AttendanceTable({ records }: { records: AttendanceRecord[] }) {
  return <div className="table-wrap" style={{ maxHeight: 500, overflowY: "auto" }}>
    <table className="data-table"><thead><tr><th>Student</th><th>Number</th><th>Checked in</th></tr></thead>
      <tbody>{records.map((record) => <tr key={record.id}><td><strong>{record.name}</strong><div className="muted" style={{ fontSize: 10, marginTop: 3 }}>{record.email}</div></td><td>{record.studentNumber}</td><td>{new Date(record.markedAt).toLocaleTimeString()}</td></tr>)}
        {records.length === 0 && <tr><td colSpan={3} className="muted">Waiting for the first check-in...</td></tr>}
      </tbody>
    </table>
  </div>;
}
