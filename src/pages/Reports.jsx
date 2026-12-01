import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Alert, Badge, Empty, Loading, fmtDate } from "../ui";

export default function Reports() {
  const [stats, setStats] = useState(null);
  const [regs, setRegs] = useState([]);
  const [certs, setCerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [range, setRange] = useState("all");

  useEffect(() => {
    Promise.all([api.stats(), api.registrations(), api.certificates()])
      .then(([s, r, c]) => { setStats(s); setRegs(r.registrations || []); setCerts(c.certificates || []); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const inRange = (iso) => {
    if (range === "all" || !iso) return true;
    const days = range === "30" ? 30 : 90;
    return Date.now() - new Date(iso).getTime() <= days * 864e5;
  };

  const regsF = useMemo(() => regs.filter((r) => inRange(r.createdAt)), [regs, range]);
  const certsF = useMemo(() => certs.filter((c) => inRange(c.requestedAt)), [certs, range]);

  const byCourse = useMemo(() => {
    const map = {};
    for (const r of regsF) {
      map[r.course] = map[r.course] || { course: r.course, students: 0, issued: 0 };
      map[r.course].students += 1;
    }
    for (const c of certsF) {
      if (c.status !== "issued") continue;
      map[c.course] = map[c.course] || { course: c.course, students: 0, issued: 0 };
      map[c.course].issued += 1;
    }
    return Object.values(map).sort((a, b) => b.students - a.students);
  }, [regsF, certsF]);

  const byAcademy = useMemo(() => {
    const map = {};
    for (const r of regsF) {
      const key = r.academy || "Direct / none";
      map[key] = map[key] || { academy: key, total: 0, approved: 0, pending: 0 };
      map[key].total += 1;
      if (r.status === "approved") map[key].approved += 1;
      if (r.status === "pending") map[key].pending += 1;
    }
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [regsF]);

  const exportCsv = (name, head, body) => {
    const csv = [head, ...body]
      .map((line) => line.map((c) => `"${String(c == null ? "" : c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `osheq-${name}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <Loading label="Preparing report…" />;

  const s = (stats && stats.stats) || {};

  return (
    <>
      <div className="page-head">
        <div>
          <h3>Reports</h3>
          <p>Registrations, approvals aur certificates ka summary — CSV export ke saath.</p>
        </div>
        <div className="page-head-actions">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value)}
            style={{ height: 38, padding: "0 12px", borderRadius: 10, border: "1px solid var(--line)", background: "#fff", fontSize: 12.5 }}
          >
            <option value="all">All time</option>
            <option value="90">Last 90 days</option>
            <option value="30">Last 30 days</option>
          </select>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>

      <div className="stat-grid">
        <div className="stat"><span className="stat-label">Registrations</span><div className="stat-value">{regsF.length}</div><div className="stat-foot">{s.students || 0} approved accounts</div></div>
        <div className="stat"><span className="stat-label">Pending approvals</span><div className="stat-value">{regsF.filter((r) => r.status === "pending").length}</div><div className="stat-foot">Needs action</div></div>
        <div className="stat"><span className="stat-label">Certificates issued</span><div className="stat-value">{certsF.filter((c) => c.status === "issued").length}</div><div className="stat-foot">{certsF.length} requests</div></div>
        <div className="stat"><span className="stat-label">Approval rate</span><div className="stat-value">{regsF.length ? Math.round((regsF.filter((r) => r.status === "approved").length / regsF.length) * 100) : 0}%</div><div className="stat-foot">Of registrations in range</div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div><h4>Course-wise breakdown</h4><p>Students registered vs certificates issued.</p></div>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => exportCsv("courses", ["Course", "Students", "Issued"], byCourse.map((c) => [c.course, c.students, c.issued]))}
          >
            Export CSV
          </button>
        </div>
        {byCourse.length === 0 ? <Empty title="No data in this range" /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Course</th><th>Students</th><th>Issued</th><th>Progress</th></tr></thead>
              <tbody>
                {byCourse.map((c) => (
                  <tr key={c.course}>
                    <td><strong>{c.course}</strong></td>
                    <td>{c.students}</td>
                    <td>{c.issued}</td>
                    <td>
                      <div className="progress-track" style={{ background: "#f2ebe0", height: 7, borderRadius: 4, minWidth: 120 }}>
                        <div style={{ width: `${c.students ? Math.min(100, (c.issued / c.students) * 100) : 0}%`, height: 7, borderRadius: 4, background: "linear-gradient(90deg,var(--brand),var(--gold))" }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div><h4>Academy-wise breakdown</h4><p>Kis academy se kitne students aaye.</p></div>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => exportCsv("academies", ["Academy", "Total", "Approved", "Pending"], byAcademy.map((a) => [a.academy, a.total, a.approved, a.pending]))}
          >
            Export CSV
          </button>
        </div>
        {byAcademy.length === 0 ? <Empty title="No data in this range" /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Academy</th><th>Total</th><th>Approved</th><th>Pending</th></tr></thead>
              <tbody>
                {byAcademy.map((a) => (
                  <tr key={a.academy}>
                    <td><strong>{a.academy}</strong></td>
                    <td>{a.total}</td>
                    <td><span style={{ color: "var(--ok)", fontWeight: 600 }}>{a.approved}</span></td>
                    <td><span style={{ color: "var(--warn)", fontWeight: 600 }}>{a.pending}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <div><h4>Latest issued certificates</h4><p>Verify links included.</p></div>
          <Link className="btn btn-outline btn-sm" to="/certificates">Manage</Link>
        </div>
        {certsF.filter((c) => c.status === "issued").length === 0 ? <Empty title="No certificates issued" /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Certificate no</th><th>Student</th><th>Course</th><th>Issued</th><th>Status</th><th>Verify</th></tr></thead>
              <tbody>
                {certsF.filter((c) => c.status === "issued").slice(0, 25).map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.certNo}</strong></td>
                    <td>{c.name}</td>
                    <td>{c.course}</td>
                    <td>{fmtDate(c.issuedAt)}</td>
                    <td><Badge status={c.status} /></td>
                    <td><a className="link" href={c.verifyUrl} target="_blank" rel="noopener noreferrer">Open</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
