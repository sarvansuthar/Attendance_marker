import { useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import "./App.css";

const students = [
  { id: 1, name: "Ishita Sharma", roll: "CS2024001", time: "10:00 AM", status: "Present", color: "#f7c873" },
  { id: 2, name: "Rohan Verma", roll: "CS2024002", time: "10:01 AM", status: "Present", color: "#88b8ff" },
  { id: 3, name: "Ananya Singh", roll: "CS2024003", time: "10:01 AM", status: "Present", color: "#ed9bcb" },
  { id: 4, name: "Kabir Patel", roll: "CS2024004", time: "10:02 AM", status: "Present", color: "#9fc98c" },
  { id: 5, name: "Meera Kapoor", roll: "CS2024005", time: "10:03 AM", status: "Present", color: "#a9a1ed" },
  { id: 6, name: "Aditya Rao", roll: "CS2024006", time: "10:04 AM", status: "Present", color: "#f5a477" },
];

const Icon = ({ name, size = 20 }) => {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    calendar: <><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></>,
    chart: <><path d="M3 3v18h18"/><path d="m7 16 4-4 3 3 5-7"/></>,
    download: <><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    scan: <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7 12h10"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
};

function App() {
  const [activeNav, setActiveNav] = useState("Attendance");
  const [isLive, setIsLive] = useState(true);
  const [course, setCourse] = useState("CS204 - Data Structures");
  const [className, setClassName] = useState("CSE - 3A");
  const [seconds, setSeconds] = useState(5);
  const [qrToken, setQrToken] = useState("campus-session-CS204-3A-1");
  const [attendance, setAttendance] = useState(students);
  const [query, setQuery] = useState("");
  const [scanOpen, setScanOpen] = useState(false);

  useEffect(() => {
    if (!isLive) return undefined;
    const timer = setInterval(() => {
      setSeconds((value) => {
        if (value <= 1) {
          setQrToken(`campus-session-${Date.now()}`);
          return 5;
        }
        return value - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isLive]);

  const filtered = useMemo(
    () => attendance.filter((student) =>
      `${student.name} ${student.roll}`.toLowerCase().includes(query.toLowerCase())
    ),
    [attendance, query]
  );

  const startSession = () => {
    setIsLive(true);
    setSeconds(5);
    setQrToken(`campus-session-${Date.now()}`);
  };

  const endSession = () => setIsLive(false);

  const exportCsv = () => {
    const rows = [["Name", "Roll Number", "Status", "Time"], ...attendance.map((s) => [s.name, s.roll, s.status, s.time])];
    const csv = rows.map((row) => row.map((value) => `"${value}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "CS204-CSE-3A-attendance.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const scanAttendance = () => {
    if (!isLive) return;
    setScanOpen(false);
    setAttendance((current) => current.some((student) => student.roll === "CS2024007")
      ? current
      : [...current, { id: 7, name: "Vivaan Nair", roll: "CS2024007", time: "10:05 AM", status: "Present", color: "#72c8c1" }]
    );
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><span /></div>
          <span>Campus</span>
        </div>
        <nav>
          {[
            ["Dashboard", "grid"],
            ["Attendance", "calendar"],
            ["Students", "users"],
            ["Reports", "chart"],
          ].map(([label, icon]) => (
            <button key={label} className={activeNav === label ? "nav-item active" : "nav-item"} onClick={() => setActiveNav(label)}>
              <Icon name={icon} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="profile">
            <div className="avatar">AM</div>
            <div><strong>Aarav Mehta</strong><span>Administrator</span></div>
          </button>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div>
            <span className="eyebrow">ADMIN CONSOLE</span>
            <h1>Attendance</h1>
          </div>
          <button className="icon-button" aria-label="Notifications"><Icon name="bell" /><i /></button>
        </header>

        <div className="content">
          <section className="controls">
            <div className="selectors">
              <label>
                <span>Class</span>
                <select value={className} onChange={(event) => setClassName(event.target.value)}>
                  <option>CSE - 3A</option>
                  <option>CSE - 3B</option>
                  <option>ECE - 2A</option>
                </select>
              </label>
              <label>
                <span>Course</span>
                <select value={course} onChange={(event) => setCourse(event.target.value)}>
                  <option>CS204 - Data Structures</option>
                  <option>CS201 - Database Systems</option>
                  <option>MA203 - Discrete Mathematics</option>
                </select>
              </label>
            </div>
            {isLive ? (
              <button className="end-button" onClick={endSession}>End session</button>
            ) : (
              <button className="start-button" onClick={startSession}>Start attendance</button>
            )}
          </section>

          <section className="session-grid">
            <div className="qr-card">
              <div className="card-heading">
                <div>
                  <span className={isLive ? "live-dot" : "live-dot stopped"} />
                  <strong>{isLive ? "Session live" : "Session ended"}</strong>
                </div>
                <span className="session-time">08:30 - 09:30</span>
              </div>

              <div className="qr-stage">
                {isLive ? (
                  <>
                    <div className="qr-wrap">
                      <QRCodeSVG value={qrToken} size={224} level="H" includeMargin={false} />
                      <div className="qr-logo">C</div>
                    </div>
                    <div className="rotation">
                      <span>Refreshes in</span>
                      <div className="progress-ring" style={{ "--progress": `${seconds * 20}%` }}>
                        <strong>{seconds}</strong>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="ended-state">
                    <div className="ended-icon">✓</div>
                    <strong>Attendance finalized</strong>
                    <span>{attendance.length} students marked present</span>
                  </div>
                )}
              </div>

              {isLive && (
                <button className="student-scan" onClick={() => setScanOpen(true)}>
                  <Icon name="scan" size={18} /> Simulate student scan
                </button>
              )}
            </div>

            <div className="dashboard-card">
              <div className="card-heading">
                <strong>Live attendance</strong>
                <span className="updated"><i /> Updated just now</span>
              </div>
              <div className="metric-row">
                <div className="metric primary">
                  <span>Present</span>
                  <strong>{attendance.length}</strong>
                  <small>of 60 students</small>
                </div>
                <div className="metric">
                  <span>Absent</span>
                  <strong>{60 - attendance.length}</strong>
                  <small>need follow-up</small>
                </div>
                <div className="metric">
                  <span>Attendance</span>
                  <strong>{Math.round((attendance.length / 60) * 100)}%</strong>
                  <small>live rate</small>
                </div>
              </div>
              <div className="progress-track"><span style={{ width: `${(attendance.length / 60) * 100}%` }} /></div>
            </div>
          </section>

          <section className="table-card">
            <div className="table-toolbar">
              <div>
                <strong>Present students</strong>
                <span>{attendance.length} records</span>
              </div>
              <div className="table-actions">
                <label className="search">
                  <Icon name="search" size={17} />
                  <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search student" />
                </label>
                <button onClick={exportCsv}><Icon name="download" size={17} /> Export CSV</button>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Student</th><th>Roll number</th><th>Status</th><th>Marked at</th></tr></thead>
                <tbody>
                  {filtered.map((student) => (
                    <tr key={student.id}>
                      <td><div className="student"><span style={{ background: student.color }}>{student.name.split(" ").map((part) => part[0]).join("")}</span><strong>{student.name}</strong></div></td>
                      <td>{student.roll}</td>
                      <td><span className="status"><i />{student.status}</span></td>
                      <td>{student.time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>

      {scanOpen && (
        <div className="modal-backdrop" onMouseDown={() => setScanOpen(false)}>
          <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-icon"><Icon name="scan" size={26} /></div>
            <h2>Mark attendance</h2>
            <p>Simulate an authenticated student scanning the active QR code.</p>
            <div className="student-confirm">
              <span>VN</span><div><strong>Vivaan Nair</strong><small>CS2024007</small></div>
            </div>
            <button className="start-button" onClick={scanAttendance}>Confirm check-in</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
