import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { Alert, Badge, Empty, Loading, fmtDate } from "../ui";

/**
 * Academy Students — har academy ke neeche us ke students aur certificates.
 * Data seedha server se aata hai (/api/admin/academy-groups), is liye students
 * apni academy ke hisab se group hote hain, chahe woh academy ne khud add kiye
 * hon ya admin ne.
 */
const STATUS_TONE = { pending: "warn", approved: "ok", rejected: "bad" };

export default function AcademyGroups() {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState({});        // academy -> expanded?
  const [busy, setBusy] = useState("");
  const [detail, setDetail] = useState(null);  // row for approve/reject confirm
  const [reason, setReason] = useState("");

  const load = () => {
    setLoading(true);
    api.academyGroups(true)
      .then((r) => { setGroups(r.groups || []); setError(""); })
      .catch((e) => setError(e.message || "Could not load academies."))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) =>
      g.academy.toLowerCase().includes(q) ||
      (g.students || []).some((s) => `${s.name} ${s.email} ${s.course}`.toLowerCase().includes(q)));
  }, [groups, search]);

  const totals = useMemo(() => {
    const t = { academies: groups.length, students: 0, pending: 0, approved: 0, certs: 0, certsPending: 0 };
    for (const g of groups) {
      t.students += g.counts.total;
      t.pending += g.counts.pending;
      t.approved += g.counts.approved;
      t.certs += g.certs.total;
      t.certsPending += g.certs.pending;
    }
    return t;
  }, [groups]);

  const act = async (type) => {
    if (!detail) return;
    setBusy(detail.id); setError(""); setMsg("");
    try {
      if (type === "approve") { await api.approveRegistration(detail.id, ""); setMsg(`${detail.name} approved — password emailed.`); }
      else if (type === "reject") { await api.rejectRegistration(detail.id, reason); setMsg(`${detail.name} rejected.`); }
      else { await api.deleteRegistration(detail.id); setMsg(`${detail.name} deleted.`); }
      setDetail(null); setReason("");
      load();
    } catch (e) { setError(e.message); } finally { setBusy(""); }
  };

  if (loading) return <Loading label="Loading academies…" />;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Academy Students</h1>
          <p className="muted">
            Students are grouped under the academy they belong to — with their certificate applications.
          </p>
        </div>
        <div className="page-head-actions">
          <input className="input" placeholder="Search academy, student, email…"
                 value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn btn-outline" onClick={load}>Refresh</button>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        {[
          ["Academies", totals.academies],
          ["Students", totals.students],
          ["Pending", totals.pending],
          ["Approved", totals.approved],
          ["Certificate requests", totals.certs],
          ["Certs pending", totals.certsPending],
        ].map(([label, value]) => (
          <div className="stat" key={label}>
            <div className="stat-top"><span className="stat-label">{label}</span></div>
            <div className="stat-value">{value}</div>
          </div>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Empty title="No academy students yet"
               hint="Students added by an academy (or by you) appear here under their academy name." />
      ) : (
        <div className="academy-groups">
          {filtered.map((g) => {
            const isOpen = !!open[g.academy];
            return (
              <section className="card" key={g.academy} style={{ marginBottom: 14 }}>
                <header className="group-head" onClick={() => setOpen({ ...open, [g.academy]: !isOpen })}>
                  <div>
                    <h4 style={{ margin: 0 }}>{g.academy}</h4>
                    <p className="muted" style={{ margin: "2px 0 0" }}>
                      {g.account ? `${g.account.email} · account ${g.account.status}` : "no login account"}
                    </p>
                  </div>
                  <div className="group-chips">
                    <span className="chip">{g.counts.total} students</span>
                    <span className="chip warn">{g.counts.pending} pending</span>
                    <span className="chip ok">{g.counts.approved} approved</span>
                    <span className="chip info">{g.certs.total} certificates</span>
                    <button className="btn btn-outline btn-sm">{isOpen ? "Hide" : "View"}</button>
                  </div>
                </header>

                {isOpen && (
                  <div className="group-body">
                    {(g.students || []).length === 0 ? (
                      <p className="muted">This academy has no students yet.</p>
                    ) : (
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Student</th><th>Email</th><th>Course</th>
                            <th>Status</th><th>Certs</th><th>Added</th><th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.students.map((s) => (
                            <tr key={s.id}>
                              <td><strong>{s.name}</strong></td>
                              <td className="muted">{s.email}</td>
                              <td>{s.course}</td>
                              <td><Badge tone={STATUS_TONE[s.status] || "warn"}>{s.status}</Badge></td>
                              <td>
                                {s.certificates.total === 0 ? "—" : (
                                  <>
                                    {s.certificates.issued} ready
                                    {s.certificates.pending ? ` · ${s.certificates.pending} pending` : ""}
                                  </>
                                )}
                              </td>
                              <td className="muted">{fmtDate(s.createdAt)}</td>
                              <td className="row-actions">
                                {s.status === "pending" && (
                                  <>
                                    <button className="btn btn-sm" disabled={busy === s.id}
                                            onClick={() => setDetail({ ...s, _act: "approve" })}>Approve</button>
                                    <button className="btn btn-outline btn-sm" disabled={busy === s.id}
                                            onClick={() => setDetail({ ...s, _act: "reject" })}>Reject</button>
                                  </>
                                )}
                                {s.status !== "pending" && (
                                  <button className="btn btn-outline btn-sm" disabled={busy === s.id}
                                          onClick={() => setDetail({ ...s, _act: "delete" })}>Delete</button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {detail && (
        <div className="modal-backdrop" onClick={() => { setDetail(null); setReason(""); }}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-head-text">
                <h4>{detail._act === "approve" ? "Approve" : detail._act === "reject" ? "Reject" : "Delete"} {detail.name}</h4>
                <p>{detail.email} · {detail.course} · {detail.academy}</p>
              </div>
              <button className="modal-close" onClick={() => { setDetail(null); setReason(""); }}>&#215;</button>
            </div>
            <div className="modal-body">
              {detail._act === "approve" && (
                <p>A password will be generated and emailed to the student. They can then sign in.</p>
              )}
              {detail._act === "reject" && (
                <div className="field">
                  <label>Reason (optional)</label>
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Incomplete documents" />
                </div>
              )}
              {detail._act === "delete" && <p>This removes the student record and its logins.</p>}
            </div>
            <div className="modal-foot">
              <button className="btn btn-outline" onClick={() => { setDetail(null); setReason(""); }}>Cancel</button>
              <button className="btn btn-primary" disabled={busy === detail.id} onClick={() => act(detail._act)}>
                {busy === detail.id ? "Working…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
