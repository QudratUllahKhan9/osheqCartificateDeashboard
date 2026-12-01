
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { Alert, Badge, Empty, Loading, Modal, fmtDate } from "../ui";

const BLANK = { name: "", location: "", phone: "", email: "", status: "Active" };

export default function Academies() {
  /* ---- list state (everything comes from the API, nothing hardcoded) ---- */
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, pages: 1, limit: 10, cities: [], statuses: [], totals: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);

  /* ---- create / edit ---- */
  const [edit, setEdit] = useState(null);
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);

  /* ---- detail drawer ---- */
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState("students");

  const load = useCallback((params) => {
    setLoading(true);
    api.academies(params)
      .then((r) => {
        setRows(r.academies || []);
        setMeta(r.meta || { total: 0, page: 1, pages: 1, limit: 10, cities: [], statuses: [], totals: {} });
        setError("");
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  /* Search is debounced, filters apply instantly, every change resets to page 1. */
  const firstRun = useRef(true);
  const limit = 10;
  useEffect(() => {
    const t = setTimeout(
      () => load({ q, city, status, page, limit }),
      firstRun.current ? 0 : 280
    );
    firstRun.current = false;
    return () => clearTimeout(t);
  }, [q, city, status, page, load]);

  const resetFilters = () => { setQ(""); setCity(""); setStatus(""); setPage(1); };

  const openNew = () => { setEdit("new"); setForm(BLANK); };
  const openEdit = (a) => {
    if (a.source === "account") {
      setError("This academy signed up itself — edit it from Academy Accounts.");
      return;
    }
    setEdit(a);
    setForm({ name: a.name, location: a.location || "", phone: a.phone || "", email: a.email || "", status: a.status || "Active" });
  };
  const close = () => { setEdit(null); setForm(BLANK); };

  const save = async () => {
    setBusy(true); setError(""); setMsg("");
    try {
      if (!form.name.trim()) throw new Error("Academy name is required.");
      if (edit === "new") await api.createAcademy(form);
      else await api.updateAcademy(edit.id, form);
      setMsg(edit === "new" ? "Academy added." : "Academy updated.");
      close();
      load({ q, city, status, page, limit });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (a) => {
    if (a.source === "account") {
      setError("Signed-up academies are removed from Academy Accounts, not here.");
      return;
    }
    if (!window.confirm(`Delete "${a.name}"? This only removes the directory entry.`)) return;
    try {
      await api.deleteAcademy(a.id);
      setMsg("Academy deleted.");
      load({ q, city, status, page, limit });
    } catch (e) { setError(e.message); }
  };

  const openDetail = async (a) => {
    setDetail({ academy: a, students: [], certificates: [], loading: true });
    setDetailTab("students");
    setDetailLoading(true);
    try {
      const r = await api.academyDetail(a.id);
      setDetail({ academy: r.academy, students: r.students || [], certificates: r.certificates || [] });
    } catch (e) {
      setError(e.message);
      setDetail(null);
    } finally { setDetailLoading(false); }
  };

  const totals = meta.totals || {};
  const cards = useMemo(() => ([
    { label: "Academies", value: totals.academies || 0, foot: "In the directory" },
    { label: "Active", value: totals.active || 0, foot: "Open for enrolment" },
    { label: "Students", value: totals.students || 0, foot: "Enrolled through academies" },
    { label: "Certificates", value: totals.certificates || 0, foot: "Issued for academies" },
  ]), [totals]);

  return (
    <>
      <div className="page-head">
        <div>
          <h3>Academy Directory</h3>
          <p>Every partner academy with its live student and certificate numbers. Search, filter and open one to see its students.</p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-outline" onClick={() => load({ q, city, status, page, limit })}>Refresh</button>
          <button className="btn btn-primary" onClick={openNew}>+ Add academy</button>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>

      <div className="stat-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))" }}>
        {cards.map((c) => (
          <div className="stat" key={c.label}>
            <span className="stat-label">{c.label}</span>
            <div className="stat-value">{c.value}</div>
            <div className="stat-foot">{c.foot}</div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="filter-row">
          <div className="field" style={{ flex: "1 1 240px" }}>
            <label>Search</label>
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Academy, city, phone or email…" />
          </div>
          <div className="field grow-0">
            <label>City</label>
            <select value={city} onChange={(e) => { setCity(e.target.value); setPage(1); }}>
              <option value="">All cities</option>
              {(meta.cities || []).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="field grow-0">
            <label>Status</label>
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All</option>
              {(meta.statuses || []).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="field grow-0" style={{ alignSelf: "flex-end" }}>
            <button className="btn btn-outline" onClick={resetFilters}>Clear</button>
          </div>
        </div>

        {loading ? (
          <Loading label="Loading academies…" />
        ) : rows.length === 0 ? (
          <Empty title="No academies in this view" note="Change the filters, or use “+ Add academy”." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Academy</th>
                    <th>Location</th>
                    <th>Contact</th>
                    <th>Students</th>
                    <th>Certificates</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.name}</strong>
                        <div className="cell-muted">
                          {a.source === "account" ? "Signed up as an academy" : `Added ${fmtDate(a.createdAt)}`}
                        </div>
                      </td>
                      <td>{a.location || "—"}</td>
                      <td>{a.phone || "—"}<div className="cell-muted">{a.email || ""}</div></td>
                      <td>
                        <strong>{a.students || 0}</strong>
                        <div className="cell-muted">{a.approved || 0} approved · {a.pending || 0} pending</div>
                      </td>
                      <td>{a.certificates || 0}</td>
                      <td><Badge status={String(a.status || "Active").toLowerCase()} /></td>
                      <td>
                        <div className="row-actions">
                          <button className="btn btn-outline btn-sm" onClick={() => openDetail(a)}>View</button>
                          <button className="btn btn-outline btn-sm" onClick={() => openEdit(a)}>Edit</button>
                          <button className="btn btn-bad btn-sm" onClick={() => remove(a)}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pager">
              <span className="cell-muted">
                {meta.total} {meta.total === 1 ? "academy" : "academies"} · page {meta.page} of {meta.pages}
              </span>
              <div className="row-actions">
                <button className="btn btn-outline btn-sm" disabled={meta.page <= 1} onClick={() => setPage(meta.page - 1)}>Previous</button>
                <button className="btn btn-outline btn-sm" disabled={meta.page >= meta.pages} onClick={() => setPage(meta.page + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* ---------------- create / edit ---------------- */}
      {edit && (
        <Modal
          title={edit === "new" ? "Add academy" : "Edit academy"}
          onClose={close}
          footer={
            <>
              <button className="btn btn-outline" onClick={close}>Cancel</button>
              <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </>
          }
        >
          <div className="form-grid">
            <div className="field full">
              <label>Academy name *</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="SafeWork Training Academy" />
            </div>
            <div className="field">
              <label>Location / city</label>
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Peshawar" />
            </div>
            <div className="field">
              <label>Phone</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="091-456789" />
            </div>
            <div className="field full">
              <label>Email</label>
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="academy@example.com" />
            </div>
            <div className="field full">
              <label>Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>
        </Modal>
      )}

      {/* ---------------- detail ---------------- */}
      {detail && (
        <Modal
          title={detail.academy.name}
          onClose={() => setDetail(null)}
          footer={<button className="btn btn-outline" onClick={() => setDetail(null)}>Close</button>}
        >
          <div className="acad-facts">
            <div><span>Location</span><b>{detail.academy.location || "—"}</b></div>
            <div><span>Phone</span><b>{detail.academy.phone || "—"}</b></div>
            <div><span>Email</span><b>{detail.academy.email || "—"}</b></div>
            <div><span>Status</span><Badge status={String(detail.academy.status || "Active").toLowerCase()} /></div>
            <div><span>Students</span><b>{detail.students.length}</b></div>
            <div><span>Certificates</span><b>{detail.certificates.length}</b></div>
          </div>

          <div className="acct-tabs" role="tablist" style={{ marginTop: 16 }}>
            <button type="button" role="tab" aria-selected={detailTab === "students"}
              className={detailTab === "students" ? "acct-tab active" : "acct-tab"}
              onClick={() => setDetailTab("students")}>
              Students ({detail.students.length})
            </button>
            <button type="button" role="tab" aria-selected={detailTab === "certificates"}
              className={detailTab === "certificates" ? "acct-tab active" : "acct-tab"}
              onClick={() => setDetailTab("certificates")}>
              Certificates ({detail.certificates.length})
            </button>
          </div>

          {detailLoading ? <Loading /> : detailTab === "students" ? (
            detail.students.length === 0
              ? <Empty title="No students yet" note="Students who pick this academy at signup appear here." />
              : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Student</th><th>Course</th><th>DOB</th><th>Status</th></tr></thead>
                    <tbody>
                      {detail.students.map((s) => (
                        <tr key={s.id}>
                          <td><strong>{s.name}</strong><div className="cell-muted">{s.email}</div></td>
                          <td>{s.course || "—"}</td>
                          <td>{s.dob || "—"}</td>
                          <td><Badge status={String(s.status || "pending").toLowerCase()} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
          ) : (
            detail.certificates.length === 0
              ? <Empty title="No certificates yet" note="Approved academy certificates appear here." />
              : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Student / Academy</th><th>Course</th><th>Certificate no</th><th>Status</th></tr></thead>
                    <tbody>
                      {detail.certificates.map((c) => (
                        <tr key={c.id}>
                          <td><strong>{c.name}</strong><div className="cell-muted">{c.studentEmail || ""}</div></td>
                          <td>{c.course || "—"}</td>
                          <td>{c.certNo || "—"}</td>
                          <td><Badge status={String(c.status || "pending").toLowerCase()} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
          )}
        </Modal>
      )}
    </>
  );
}
