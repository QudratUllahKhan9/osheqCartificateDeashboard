import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Alert, Badge, Empty, Loading, Stat, fmtDate } from "../ui";

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api.stats()
      .then((r) => { setData(r); setError(""); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const s = (data && data.stats) || {};
  const monthly = (data && data.monthly) || [];

  const maxBar = useMemo(
    () => Math.max(1, ...monthly.map((m) => Math.max(m.registrations, m.certificates))),
    [monthly]
  );

  const issued = s.issuedCertificates || 0;
  const pendingC = s.pendingCertificates || 0;
  const rejectedC = s.rejectedCertificates || 0;
  const totalC = issued + pendingC + rejectedC || 1;

  const pct = (n) => Math.round((n / totalC) * 100);
  const donation = `conic-gradient(
    var(--ok) 0% ${pct(issued)}%,
    var(--warn) ${pct(issued)}% ${pct(issued) + pct(pendingC)}%,
    var(--bad) ${pct(issued) + pct(pendingC)}% 100%
  )`;

  if (loading && !data) return <Loading label="Loading dashboard…" />;

  return (
    <>
      {error && <Alert kind="error">{error} — is the backend running?</Alert>}

      <div className="page-head">
        <div>
          <h3>Welcome back</h3>
          <p>Manage registrations, students and certificates from here.</p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-outline" onClick={load}>Refresh</button>
          <Link className="btn btn-primary" to="/certificates">Review certificates</Link>
        </div>
      </div>

      <div className="stat-grid">
        <Stat icon="👥" label="Total students" value={s.students || 0} tone="brand" foot={`${s.registrations || 0} total registrations`} />
        <Stat icon="⏳" label="Pending approvals" value={s.pendingRegistrations || 0} tone="warn" foot="Admin action required" />
        <Stat icon="🎓" label="Certificates issued" value={issued} tone="ok" foot={`${s.certificates || 0} requests total`} />
        <Stat icon="🏫" label="Academies" value={s.academies || 0} tone="info" foot="Partner network" />
      </div>

      <div className="chart-grid">
        <div className="card">
          <div className="card-head">
            <div>
              <h4>Monthly activity</h4>
              <p>Registrations vs issued certificates</p>
            </div>
            <div className="legend">
              <span><i style={{ background: "var(--brand)" }} />Registrations</span>
              <span><i style={{ background: "var(--gold)" }} />Certificates</span>
            </div>
          </div>
          <div className="card-body">
            <div className="bars">
              {monthly.map((m) => (
                <div className="bar-col" key={m.month}>
                  <div className="bar-stack">
                    <div className="bar b1" style={{ height: `${(m.registrations / maxBar) * 100}%` }} title={`${m.registrations} registrations`} />
                    <div className="bar b2" style={{ height: `${(m.certificates / maxBar) * 100}%` }} title={`${m.certificates} certificates`} />
                  </div>
                  <span>{m.month}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <h4>Certificate status</h4>
              <p>Overall distribution</p>
            </div>
          </div>
          <div className="card-body">
            <div className="donut-wrap">
              <div className="donut" style={{ background: donation }}>
                <div className="donut-val">
                  <b>{pct(issued)}%</b>
                  <span>Issued</span>
                </div>
              </div>
              <div className="donut-legend">
                <div><span><i style={{ background: "var(--ok)" }} />Issued</span><b>{issued}</b></div>
                <div><span><i style={{ background: "var(--warn)" }} />Pending</span><b>{pendingC}</b></div>
                <div><span><i style={{ background: "var(--bad)" }} />Rejected</span><b>{rejectedC}</b></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h4>Pending certificate requests</h4>
            <p>Approving a request creates the PDF and emails it to the student.</p>
          </div>
          <Link className="btn btn-outline btn-sm" to="/certificates">View certificates</Link>
        </div>

        {(data && data.recentCertificates && data.recentCertificates.length) ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Course</th>
                  <th>Requested</th>
                  <th>Status</th>
                  <th>Certificate no</th>
                </tr>
              </thead>
              <tbody>
                {data.recentCertificates.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.name}</strong><div className="cell-muted">{c.email}</div></td>
                    <td>{c.course}</td>
                    <td>{fmtDate(c.requestedAt)}</td>
                    <td><Badge status={c.status} /></td>
                    <td>{c.certNo || <span className="cell-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No certificate requests" note="Requests from the student portal appear here." />
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h4>Recent registrations</h4>
            <p>Latest students jo register hue.</p>
          </div>
          <Link className="btn btn-outline btn-sm" to="/students">All students</Link>
        </div>

        {(data && data.recentRegistrations && data.recentRegistrations.length) ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Course</th>
                  <th>DOB</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.recentRegistrations.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.email}</td>
                    <td>{r.course}</td>
                    <td>{r.dob || "—"}</td>
                    <td><Badge status={r.status} /></td>
                    <td><Link className="link" to={`/students/${r.id}`}>View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No registrations yet" note="Students appear here after they apply on the website." />
        )}
      </div>
    </>
  );
}
