import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { Alert, Badge, Empty, Loading, Modal, fmtDate } from "../ui";

const TABS = [
  { value: "pending", key: "pending", label: "Pending" },
  { value: "approved", key: "approved", label: "Approved" },
  { value: "rejected", key: "rejected", label: "Rejected" },
  { value: "", key: "all", label: "All" },
];

export default function Registrations() {
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busyId, setBusyId] = useState("");

  const [status, setStatus] = useState("pending");
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, all: 0 });
  const [search, setSearch] = useState(params.get("q") || "");

  /* Server-side paging: the API returns 25 rows + { total, pages, counts } so a
     big database never ships to the browser. */
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, pages: 1, page: 1, limit: 25 });
  const firstRun = useRef(true);

  /* Admin seedha record bana sakta hai (walk-in student / naya academy). */
  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [addErr, setAddErr] = useState("");
  const [addForm, setAddForm] = useState({
    type: "student", name: "", email: "", dob: "", course: "", academy: "", status: "pending",
  });

  const submitAdd = async () => {
    setAddErr("");
    const f = addForm;
    if (!f.name.trim()) return setAddErr("Name is required.");
    if (!f.email.trim()) return setAddErr("Email is required.");
    if (!f.course.trim()) return setAddErr("Course is required.");
    setAddBusy(true);
    try {
      const r = await api.createRegistration({
        type: f.type, name: f.name.trim(), email: f.email.trim(), dob: f.dob.trim(),
        course: f.course.trim(), academy: f.type === "academy" ? f.academy.trim() : "",
        status: f.status,
      });
      setMsg(`${f.type === "academy" ? "Academy" : "Student"} "${r.registration?.name || f.name}" added (${r.registration?.status || f.status}).`);
      setAddOpen(false);
      setAddForm({ type: "student", name: "", email: "", dob: "", course: "", academy: "", status: "pending" });
      load(status, page, search);
    } catch (e) {
      setAddErr(e.message || "Could not add the record.");
    } finally {
      setAddBusy(false);
    }
  };

  const [confirm, setConfirm] = useState(null); // { type: approve|reject|delete, row }
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");

  const load = (nextStatus = status, nextPage = page, q = search) => {
    setLoading(true);
    api.registrations(nextStatus || undefined, "student", {
      page: nextPage, limit: 25, q: (q || "").trim() || undefined,
    })
      .then((r) => {
        setRows(r.registrations || []);
        setMeta({ total: r.total || 0, pages: r.pages || 1, page: r.page || 1, limit: r.limit || 25 });
        if (r.counts) {
          setCounts({
            pending: r.counts.pending || 0,
            approved: r.counts.approved || 0,
            rejected: r.counts.rejected || 0,
            all: r.counts.all || 0,
          });
        }
        setError("");
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(status, page); /* eslint-disable-next-line */ }, [status, page]);

  /* Typing re-queries the server (debounced) instead of filtering 25 rows locally. */
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return undefined; }
    const t = setTimeout(() => { setPage(1); load(status, 1, search); }, 280);
    return () => clearTimeout(t);
    /* eslint-disable-next-line */
  }, [search]);

  const loadCounts = () => {
    api.stats()
      .then((r) => {
        const st = r.stats || {};
        setCounts({
          pending: st.pendingRegistrations || 0,
          approved: st.approvedRegistrations || 0,
          rejected: st.rejectedRegistrations || 0,
          all: st.registrations || 0,
        });
      })
      .catch(() => {});
  };

  /* counts now arrive with the list response (no extra /stats round-trip) */

  useEffect(() => {
    const q = params.get("q");
    if (q !== null) setSearch(q);
  }, [params]);

  /* The server already applied the search — nothing to re-filter here. */
  const filtered = rows;

  const open = (type, row) => { setConfirm({ type, row }); setPassword(""); setReason(""); };
  const close = () => { setConfirm(null); setPassword(""); setReason(""); };

  const afterAction = (text) => {
    setMsg(text); close();
    load(status, page, search);
  };

  const doApprove = async () => {
    const row = confirm.row;
    setBusyId(row.id); setError(""); setMsg("");
    try {
      const r = await api.approveRegistration(row.id, password.trim());
      const mailNote = r.mail && r.mail.delivered
        ? `Sent to ${row.email}.`
        : `SMTP is off — the password is in the outbox: ${r.credentials.password}`;
      afterAction(`Approved: ${row.name}. ${mailNote}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId("");
    }
  };

  const doReject = async () => {
    const row = confirm.row;
    setBusyId(row.id); setError(""); setMsg("");
    try {
      await api.rejectRegistration(row.id, reason.trim());
      afterAction(`Rejected: ${row.name}. The student was emailed.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId("");
    }
  };

  const doDelete = async () => {
    const row = confirm.row;
    setBusyId(row.id); setError(""); setMsg("");
    try {
      await api.deleteRegistration(row.id);
      afterAction(`Deleted: ${row.name}. Uske certificates bhi hata diye gaye.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId("");
    }
  };

  const exportCsv = () => {
    const head = ["Name", "Email", "DOB", "Course", "Academy", "Phone", "Status", "Registered"];
    const body = filtered.map((r) => [r.name, r.email, r.dob, r.course, r.academy, r.phone, r.status, fmtDate(r.createdAt)]);
    const csv = [head, ...body]
      .map((line) => line.map((c) => `"${String(c == null ? "" : c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "osheq-students.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h3>Students</h3>
          <p>New applications start as pending. Only after approval is the password emailed and sign-in allowed.</p>
        </div>
        <div className="page-head-actions">
          <button
            className="btn btn-primary"
            onClick={() => {
              setAddErr("");
              setAddForm({ type: "student", name: "", email: "", dob: "", course: "", academy: "", status: "pending" });
              setAddOpen(true);
            }}
          >
            + Add Student
          </button>
          <button
            className="btn btn-outline"
            onClick={() => {
              setAddErr("");
              setAddForm({ type: "academy", name: "", email: "", dob: "", course: "", academy: "", status: "pending" });
              setAddOpen(true);
            }}
          >
            + Add Academy
          </button>
          <button className="btn btn-outline" onClick={exportCsv}>Export CSV</button>
          <button className="btn btn-outline" onClick={() => load(status)} disabled={loading}>Refresh</button>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>

      <div className="card">
        <div className="filter-row">
          <div className="field" style={{ flex: "1 1 240px" }}>
            <label>Search</label>
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setParams(e.target.value ? { q: e.target.value } : {}); }}
              placeholder="Name, email or course…"
            />
          </div>
          <div className="field grow-0" style={{ flex: "1 1 100%" }}>
            <label>Status</label>
            <div role="tablist" aria-label="Filter registrations by status"
                 style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {TABS.map((t) => {
                const active = status === t.value;
                return (
                  <button
                    key={t.value || "all"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatus(t.value)}
                    style={{
                      display: "inline-flex", alignItems: "center", gap: 8,
                      padding: "8px 14px", borderRadius: 999, cursor: "pointer",
                      fontSize: ".82rem", fontWeight: 600,
                      border: `1px solid ${active ? "var(--brand)" : "var(--line)"}`,
                      background: active ? "var(--brand)" : "#fff",
                      color: active ? "#fff" : "var(--text-2)",
                    }}
                  >
                    {t.label}
                    <b style={{ opacity: 0.85, fontWeight: 700 }}>{counts[t.key]}</b>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {loading ? (
          <Loading />
        ) : filtered.length === 0 ? (
          <Empty
            title={status === "pending" ? "No pending registrations" : "No record found"}
            note="Applications submitted on the public /register page appear here."
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Course</th>
                  <th>DOB</th>
                  <th>Registered</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                      <div className="cell-muted">{r.email}</div>
                    </td>
                    <td>{r.course}</td>
                    <td>{r.dob || "—"}</td>
                    <td>{fmtDate(r.createdAt)}</td>
                    <td>
                      <Badge status={r.status} />
                      {r.status === "rejected" && r.rejectReason && (
                        <div className="cell-muted" style={{ marginTop: 3 }}>{r.rejectReason}</div>
                      )}
                    </td>
                    <td>
                      <div className="row-actions">
                        <Link className="btn btn-outline btn-sm" to={`/students/${r.id}`}>View</Link>

                        {r.status !== "approved" && (
                          <button className="btn btn-ok btn-sm" disabled={busyId === r.id} onClick={() => open("approve", r)}>
                            Approve
                          </button>
                        )}
                        {r.status !== "rejected" && (
                          <button className="btn btn-outline btn-sm" disabled={busyId === r.id} onClick={() => open("reject", r)}>
                            Reject
                          </button>
                        )}
                        {r.status === "approved" && (
                          <button className="btn btn-outline btn-sm" disabled={busyId === r.id} onClick={() => open("approve", r)} title="Create a new password and email it">
                            Reset password
                          </button>
                        )}
                        <button className="btn btn-bad btn-sm" disabled={busyId === r.id} onClick={() => open("delete", r)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirm && confirm.type === "approve" && (
        <Modal
          title={confirm.row.status === "approved" ? "Reset student password" : "Approve registration"}
          subtitle={`${confirm.row.name} · ${confirm.row.email}`}
          onClose={close}
          footer={
            <>
              <button className="btn btn-outline" onClick={close}>Cancel</button>
              <button className="btn btn-primary" onClick={doApprove} disabled={busyId === confirm.row.id}>
                {busyId === confirm.row.id ? "Working…" : "Approve & send password"}
              </button>
            </>
          }
        >
          <div className="alert info">
            Approving activates the account and emails the password to <b>{confirm.row.email}</b> .
            Leave the password empty and the system will create one.
          </div>
          <div className="field">
            <label>Custom password (optional, min 8 chars)</label>
            <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Auto-generate" />
          </div>
        </Modal>
      )}

      {confirm && confirm.type === "reject" && (
        <Modal
          title="Reject registration"
          subtitle={`${confirm.row.name} · ${confirm.row.email}`}
          onClose={close}
          footer={
            <>
              <button className="btn btn-outline" onClick={close}>Cancel</button>
              <button className="btn btn-bad" onClick={doReject} disabled={busyId === confirm.row.id}>
                {busyId === confirm.row.id ? "Working…" : "Reject"}
              </button>
            </>
          }
        >
          <div className="alert warn">
            After rejecting, the student cannot sign in. The reason is emailed, so write it clearly.
          </div>
          <div className="field">
            <label>Reason (sent by email)</label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Documents incomplete…" />
          </div>
        </Modal>
      )}

      {confirm && confirm.type === "delete" && (
        <Modal
          title="Delete registration"
          subtitle={`${confirm.row.name} · ${confirm.row.email}`}
          onClose={close}
          footer={
            <>
              <button className="btn btn-outline" onClick={close}>Cancel</button>
              <button className="btn btn-bad" onClick={doDelete} disabled={busyId === confirm.row.id}>
                {busyId === confirm.row.id ? "Deleting…" : "Yes, delete permanently"}
              </button>
            </>
          }
        >
          <div className="alert error">
            This action is permanent. The student account and all its certificate records are deleted,
            and the student can no longer sign in. This cannot be undone.
          </div>
        </Modal>
      )}

      {meta.pages > 1 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, flexWrap: "wrap" }}>
          <span style={{ fontSize: ".82rem", color: "var(--text-2)" }}>
            Page {meta.page} of {meta.pages} · {meta.total} total
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn btn-outline" disabled={meta.page <= 1 || loading}
              onClick={() => { const p = meta.page - 1; setPage(p); load(status, p, search); }}>Previous</button>
            <button className="btn btn-outline" disabled={meta.page >= meta.pages || loading}
              onClick={() => { const p = meta.page + 1; setPage(p); load(status, p, search); }}>Next</button>
          </div>
        </div>
      )}
      <Modal
        open={addOpen}
        title="Add Student or Academy"
        onClose={() => setAddOpen(false)}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setAddOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={submitAdd} disabled={addBusy}>
              {addBusy ? "Saving…" : "Save record"}
            </button>
          </>
        }
      >
        <Alert kind="error">{addErr}</Alert>
        <div className="field">
          <label>Type</label>
          <select
            value={addForm.type}
            onChange={(e) => setAddForm({ ...addForm, type: e.target.value })}
          >
            <option value="student">Student</option>
            <option value="academy">Academy (ATP)</option>
          </select>
        </div>
        <div className="field">
          <label>{addForm.type === "academy" ? "Academy name" : "Full name"}</label>
          <input
            value={addForm.name}
            onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
            placeholder={addForm.type === "academy" ? "HSE Academy Pvt Ltd." : "Qudrat Ullah Khan"}
          />
        </div>
        <div className="field">
          <label>Email</label>
          <input
            type="email"
            value={addForm.email}
            onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
            placeholder="student@example.com"
          />
        </div>
        {addForm.type === "student" ? (
          <div className="field">
            <label>Date of birth</label>
            <input
              value={addForm.dob}
              onChange={(e) => setAddForm({ ...addForm, dob: e.target.value })}
              placeholder="12-05-1990"
            />
          </div>
        ) : (
          <div className="field">
            <label>Academy contact person (optional)</label>
            <input
              value={addForm.academy}
              onChange={(e) => setAddForm({ ...addForm, academy: e.target.value })}
              placeholder="Contact person name"
            />
          </div>
        )}
        <div className="field">
          <label>Course</label>
          <input
            value={addForm.course}
            onChange={(e) => setAddForm({ ...addForm, course: e.target.value })}
            placeholder="e.g. Scaffolding (Train the Trainer)"
          />
        </div>
        <div className="field">
          <label>Status</label>
          <select
            value={addForm.status}
            onChange={(e) => setAddForm({ ...addForm, status: e.target.value })}
          >
            <option value="pending">Pending (approve later)</option>
            <option value="approved">Approved now</option>
          </select>
        </div>
      </Modal>
    </>
  );
}
