import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { Alert, Badge, Empty, Loading, Modal, fmtDate } from "../ui";

/**
 * Academy accounts — ATP / training provider logins.
 * Student accounts se alag rakhe jate hain (type: "academy"), taake
 * admin panel me dono ka data apni apni jagah dikhe aur edit ho sake.
 */
const TABS = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "", label: "All" },
];

export default function AcademyAccounts() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState("");

  const [status, setStatus] = useState("pending");
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, all: 0 });
  const [search, setSearch] = useState("");

  const [confirm, setConfirm] = useState(null); // { type: approve|reject|edit, row }
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  const [form, setForm] = useState({ name: "", email: "", academy: "", phone: "" });

  const load = (nextStatus = status) => {
    setLoading(true);
    api.registrations(nextStatus || undefined, "academy")
      .then((r) => { setRows(r.registrations || []); setError(""); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(status); /* eslint-disable-next-line */ }, [status]);

  const loadCounts = () => {
    api.registrations(undefined, "academy")
      .then((r) => {
        const list = r.registrations || [];
        setCounts({
          pending: list.filter((x) => x.status === "pending").length,
          approved: list.filter((x) => x.status === "approved").length,
          rejected: list.filter((x) => x.status === "rejected").length,
          all: list.length,
        });
      })
      .catch(() => {});
  };

  useEffect(() => { loadCounts(); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => `${r.name} ${r.email} ${r.academy}`.toLowerCase().includes(q));
  }, [rows, search]);

  const afterAction = (text) => {
    setMsg(text);
    setConfirm(null);
    setPassword("");
    setReason("");
    load(status);
    loadCounts();
  };

  const doApprove = async () => {
    setBusyId(confirm.row.id);
    setError("");
    try {
      await api.approveRegistration(confirm.row.id, password);
      afterAction("Academy approved — the password was emailed to the academy.");
    } catch (e) { setError(e.message); } finally { setBusyId(""); }
  };

  const doReject = async () => {
    setBusyId(confirm.row.id);
    setError("");
    try {
      await api.rejectRegistration(confirm.row.id, reason);
      afterAction("Academy rejected.");
    } catch (e) { setError(e.message); } finally { setBusyId(""); }
  };

  const doDelete = async () => {
    setBusyId(confirm.row.id);
    setError("");
    try {
      await api.deleteRegistration(confirm.row.id);
      afterAction("Academy account deleted.");
    } catch (e) { setError(e.message); } finally { setBusyId(""); }
  };

  const doEdit = async () => {
    setBusyId(confirm.row.id);
    setError("");
    try {
      await api.updateRegistration(confirm.row.id, form);
      afterAction("Academy details updated.");
    } catch (e) { setError(e.message); } finally { setBusyId(""); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Academies</h1>
          <p className="muted">
            ATP / training provider accounts — only academy-type accounts appear here.
          </p>
        </div>
        <div className="page-head-actions">
          <button className="btn" onClick={() => { load(status); loadCounts(); }}>Refresh</button>
        </div>
      </div>

      <div className="card">
        <div className="tabs" role="tablist" aria-label="Academy status">
          {TABS.map((t) => (
            <button
              key={t.value || "all"}
              role="tab"
              aria-selected={status === t.value}
              className={`tab ${status === t.value ? "active" : ""}`}
              onClick={() => setStatus(t.value)}
            >
              {t.label}
              <span className="tab-count">
                {t.value === "" ? counts.all : counts[t.value] || 0}
              </span>
            </button>
          ))}
        </div>

        <div className="toolbar">
          <input
            className="input"
            placeholder="Search by name, email or academy…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {msg && <Alert kind="ok">{msg}</Alert>}
        {error && <Alert kind="error">{error}</Alert>}

        {loading ? (
          <Loading label="Loading academy accounts…" />
        ) : filtered.length === 0 ? (
          <Empty title="No academy accounts" hint="Academy accounts appear here after sign-up." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Academy</th>
                  <th>Contact</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Registered</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.academy || r.name}</strong>
                      <div className="muted small">{r.name}</div>
                    </td>
                    <td>{r.name}</td>
                    <td>{r.email}</td>
                    <td>{r.phone || "—"}</td>
                    <td><Badge status={r.status} /></td>
                    <td>{fmtDate(r.createdAt)}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          setForm({ name: r.name, email: r.email, academy: r.academy || "", phone: r.phone || "" });
                          setConfirm({ type: "edit", row: r });
                        }}
                      >
                        Edit
                      </button>
                      {r.status !== "approved" && (
                        <button
                          className="btn btn-sm btn-primary"
                          disabled={busyId === r.id}
                          onClick={() => { setPassword(""); setConfirm({ type: "approve", row: r }); }}
                        >
                          Approve
                        </button>
                      )}
                      {r.status !== "rejected" && (
                        <button
                          className="btn btn-sm btn-danger"
                          disabled={busyId === r.id}
                          onClick={() => { setReason(""); setConfirm({ type: "reject", row: r }); }}
                        >
                          Reject
                        </button>
                      )}
                      <button className="btn btn-sm" onClick={() => setConfirm({ type: "delete", row: r })}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirm?.type === "approve" && (
        <Modal title={`Approve ${confirm.row.academy || confirm.row.name}`} onClose={() => setConfirm(null)}>
          <p className="muted">
            Leave the password empty and the system will create one. The password will be emailed to the academy at{" "}
            <b>{confirm.row.email}</b> 
          </p>
          <label className="label">Password (optional)</label>
          <input className="input" type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="auto-generate" />
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={doApprove} disabled={busyId === confirm.row.id}>
              {busyId === confirm.row.id ? "Approving…" : "Approve & email password"}
            </button>
          </div>
        </Modal>
      )}

      {confirm?.type === "reject" && (
        <Modal title={`Reject ${confirm.row.academy || confirm.row.name}`} onClose={() => setConfirm(null)}>
          <label className="label">Wajah (optional)</label>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Documents are not clear…" />
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn btn-danger" onClick={doReject} disabled={busyId === confirm.row.id}>Reject</button>
          </div>
        </Modal>
      )}

      {confirm?.type === "delete" && (
        <Modal title="Delete academy account" onClose={() => setConfirm(null)}>
          <p><b>{confirm.row.academy || confirm.row.name}</b> — delete this account? This cannot be undone.</p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn btn-danger" onClick={doDelete} disabled={busyId === confirm.row.id}>Delete</button>
          </div>
        </Modal>
      )}

      {confirm?.type === "edit" && (
        <Modal title="Edit academy" onClose={() => setConfirm(null)}>
          <label className="label">Academy name</label>
          <input className="input" value={form.academy} onChange={(e) => setForm({ ...form, academy: e.target.value })} />
          <label className="label">Contact person</label>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <label className="label">Email</label>
          <input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <label className="label">Phone</label>
          <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <div className="modal-actions">
            <button className="btn" onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={doEdit} disabled={busyId === confirm.row.id}>Save</button>
          </div>
        </Modal>
      )}
    </>
  );
}
