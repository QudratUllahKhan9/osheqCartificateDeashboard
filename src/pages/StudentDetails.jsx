import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { Alert, Badge, Empty, Loading, Modal, fmtDate, initials } from "../ui";

export default function StudentDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const [edit, setEdit] = useState(null);
  const [form, setForm] = useState({});
  const [approveOpen, setApproveOpen] = useState(false);
  const [password, setPassword] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    api.registration(id)
      .then((r) => {
        setData(r);
        setForm({
          name: r.registration.name, email: r.registration.email,
          course: r.registration.course, dob: r.registration.dob,
          academy: r.registration.academy, phone: r.registration.phone,
        });
        setError("");
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true); setError(""); setMsg("");
    try {
      await api.updateRegistration(id, form);
      setMsg("Details update ho gaye.");
      setEdit(null);
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await api.approveRegistration(id, password.trim());
      setMsg(
        r.mail && r.mail.delivered
          ? `Approved. The password was emailed.`
          : `Approved. SMTP is off — password: ${r.credentials.password}`
      );
      setApproveOpen(false); setPassword("");
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm("Delete this student and their certificates?")) return;
    try { await api.deleteRegistration(id); navigate("/students"); }
    catch (e) { setError(e.message); }
  };

  if (loading) return <Loading />;

  if (!data) {
    return (
      <>
        <Link className="btn btn-outline btn-sm" to="/students">← Back</Link>
        <div style={{ marginTop: 16 }}><Alert kind="error">{error || "Student not found."}</Alert></div>
      </>
    );
  }

  const r = data.registration;
  const certs = data.certificates || [];

  return (
    <>
      <div className="page-head">
        <div>
          <Link className="link" to="/students">← Back to students</Link>
          <h3 style={{ marginTop: 6 }}>{r.name}</h3>
          <p>{r.email}</p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-outline" onClick={() => setEdit(true)}>Edit details</button>
          {r.status !== "approved"
            ? <button className="btn btn-primary" onClick={() => setApproveOpen(true)}>Approve</button>
            : <button className="btn btn-outline" onClick={() => setApproveOpen(true)}>Reset password</button>}
          <button className="btn btn-bad" onClick={remove}>Delete</button>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-body" style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div className="avatar" style={{ width: 54, height: 54, fontSize: 17 }}>{initials(r.name)}</div>
          <div style={{ minWidth: 200 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <strong style={{ fontSize: 16 }}>{r.name}</strong>
              <Badge status={r.status} />
            </div>
            <div className="cell-muted" style={{ marginTop: 4 }}>
              Registered {fmtDate(r.createdAt)}
              {r.approvedAt ? ` · Approved ${fmtDate(r.approvedAt)}` : ""}
            </div>
          </div>
        </div>
      </div>

      <div className="kv-grid" style={{ marginBottom: 16 }}>
        <Info label="Email" value={r.email} />
        <Info label="Date of birth" value={r.dob || "—"} />
        <Info label="Course" value={r.course || "—"} />
        <Info label="Academy" value={r.academy || "—"} />
        <Info label="Phone" value={r.phone || "—"} />
        <Info label="Password set" value={r.hasPassword ? "Yes" : "No"} />
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h4>Certificate applications</h4>
            <p>Is student ki requests aur unka status.</p>
          </div>
          <Link className="btn btn-outline btn-sm" to="/certificates">View certificates</Link>
        </div>

        {certs.length === 0 ? (
          <Empty title="No applications" note="Requests appear here after the student applies." />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Certificate no</th><th>Course</th><th>Requested</th><th>Issued</th><th>Status</th><th>File</th></tr>
              </thead>
              <tbody>
                {certs.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.certNo || "—"}</strong></td>
                    <td>{c.course}</td>
                    <td>{fmtDate(c.requestedAt)}</td>
                    <td>{c.issuedAt ? fmtDate(c.issuedAt) : "—"}</td>
                    <td><Badge status={c.status} /></td>
                    <td>
                      {c.status === "issued" ? (
                        <a className="link" href={c.verifyUrl} target="_blank" rel="noopener noreferrer">Verify link</a>
                      ) : <span className="cell-muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {edit && (
        <Modal
          title="Edit student"
          subtitle={r.email}
          onClose={() => setEdit(null)}
          footer={
            <>
              <button className="btn btn-outline" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
            </>
          }
        >
          <div className="form-grid">
            <div className="field full">
              <label>Full name</label>
              <input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="field full">
              <label>Email</label>
              <input value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="field">
              <label>Date of birth</label>
              <input type="date" value={form.dob || ""} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
            </div>
            <div className="field">
              <label>Phone</label>
              <input value={form.phone || ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div className="field full">
              <label>Course</label>
              <input value={form.course || ""} onChange={(e) => setForm({ ...form, course: e.target.value })} />
            </div>
            <div className="field full">
              <label>Academy</label>
              <input value={form.academy || ""} onChange={(e) => setForm({ ...form, academy: e.target.value })} />
            </div>
          </div>
        </Modal>
      )}

      {approveOpen && (
        <Modal
          title={r.status === "approved" ? "Reset password" : "Approve registration"}
          subtitle={`${r.name} · ${r.email}`}
          onClose={() => setApproveOpen(false)}
          footer={
            <>
              <button className="btn btn-outline" onClick={() => setApproveOpen(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={approve} disabled={busy}>{busy ? "Working…" : "Approve & send email"}</button>
            </>
          }
        >
          <div className="alert info">
            New password <b>{r.email}</b> — a reset will be sent there. Leave it empty to generate one automatically.
          </div>
          <div className="field">
            <label>Custom password (optional)</label>
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Auto-generate" />
          </div>
        </Modal>
      )}
    </>
  );
}

function Info({ label, value }) {
  return (
    <div className="kv">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
