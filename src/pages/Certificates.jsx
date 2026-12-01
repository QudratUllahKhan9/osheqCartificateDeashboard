import { useEffect, useMemo, useRef, useState } from "react";
import { api, apiUrl } from "../api";
import { adminAuth } from "../api";
import { Alert, Badge, Empty, Loading, Modal, fmtDate } from "../ui";

/** Approve a request: admin confirms the exact name / course / DOB that will be printed. */
export default function Certificates() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [acctType, setAcctType] = useState("student");   // student | academy

  /* Paging + server search, same contract as the students page. */
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, pages: 1, page: 1, limit: 25 });
  const [countsServer, setCountsServer] = useState({ pending: 0, issued: 0, rejected: 0, all: 0 });
  const firstRun = useRef(true);

  const [target, setTarget] = useState(null);
  const [form, setForm] = useState({ name: "", course: "", provider: "", certNo: "", issueDate: "" });
  const [busy, setBusy] = useState(false);

  const [viewer, setViewer] = useState(null);
  const [defaultProvider, setDefaultProvider] = useState("");

  useEffect(() => {
    api.config()
      .then((r) => setDefaultProvider(r.provider || ""))
      .catch(() => {});
  }, []);

  const load = (nextPage = page, q = search) => {
    setLoading(true);
    api.certificates(status || undefined, acctType, {
      page: nextPage, limit: 25, q: (q || "").trim() || undefined,
    })
      .then((r) => {
        setRows(r.certificates || []);
        setMeta({ total: r.total || 0, pages: r.pages || 1, page: r.page || 1, limit: r.limit || 25 });
        if (r.counts) setCountsServer(r.counts);
        setError("");
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(page); /* eslint-disable-next-line */ }, [status, acctType, page]);

  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return undefined; }
    const t = setTimeout(() => { setPage(1); load(1, search); }, 280);
    return () => clearTimeout(t);
    /* eslint-disable-next-line */
  }, [search]);

  const courseOptions = useMemo(
    () => [...new Set(rows.map((c) => c.course).filter(Boolean))].sort(),
    [rows]
  );

  /* Search runs on the server; only the course dropdown stays client-side. */
  const filtered = useMemo(
    () => (courseFilter ? rows.filter((c) => c.course === courseFilter) : rows),
    [rows, courseFilter]
  );

  const open = (c) => {
    setTarget(c);
    setForm({
      name: c.name, course: c.course,
      provider: defaultProvider || c.provider || "",
      /* Empty = the design is picked from the course (First Aid = first design, others = standard). */
      template: "",
      certNo: "",
      issueDate: new Date().toISOString().slice(0, 10),
    });
  };

  const approve = async () => {
    setBusy(true); setError(""); setMsg("");
    try {
      const r = await api.approveCertificate(target.id, form);
      setMsg(
        `Certificate ${r.certificate.certNo} issued.` +
        (r.mail && r.mail.delivered ? " An email was sent to the student." : " (SMTP is off — the email is in the outbox.)")
      );
      setTarget(null);
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const reject = async (c) => {
    const reason = window.prompt("Reason for rejection (shown to the student):", "");
    if (reason === null) return;
    try {
      await api.rejectCertificate(c.id, reason);
      setMsg(`Request rejected: ${c.name}`);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  /** Preview needs the admin token — fetch as blob instead of a plain link. */
  const previewPng = async (c) => {
    try {
      const res = await fetch(apiUrl(`/api/certificates/${c.id}/preview`), {
        headers: { Authorization: `Bearer ${adminAuth.token()}` },
      });
      if (!res.ok) throw new Error("Preview is not available.");
      setViewer({ url: URL.createObjectURL(await res.blob()), certNo: c.certNo });
    } catch (e) { setError(e.message); }
  };

  /* Admin download: authenticated route first, public route by number second
     (the API rebuilds the PDF when /tmp no longer has it). */
  const downloadPdf = async (c) => {
    const urls = [
      { u: apiUrl(`/api/certificates/${c.id}/download`), h: { Authorization: `Bearer ${adminAuth.token()}` } },
      { u: apiUrl(`/api/pdf/${encodeURIComponent(c.certNo || "")}`), h: {} },
    ];
    let msg = "PDF is not available.";
    for (const t of urls) {
      try {
        const res = await fetch(t.u, { headers: t.h });
        if (!res.ok) { try { msg = (await res.json()).error || msg; } catch { /* ignore */ } continue; }
        const blob = await res.blob();
        if (!blob.size) continue;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = `OSHEQ-${c.certNo}.pdf`; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        return;
      } catch (err) { msg = err.message || msg; }
    }
    setError(msg);
  };

  const counts = { pending: countsServer.pending || 0, issued: countsServer.issued || 0 };

  return (
    <>
      <div className="page-head">
        <div>
          <h3>Certificates</h3>
          <p>Approve a request — the PDF is made with a QR verify link and emailed to the student.</p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-outline" onClick={load}>Refresh</button>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>

      <div className="stat-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0,1fr))" }}>
        <div className="stat"><span className="stat-label">In this view</span><div className="stat-value">{meta.total}</div><div className="stat-foot">Status filter applied</div></div>
        <div className="stat"><span className="stat-label">Pending</span><div className="stat-value">{counts.pending}</div><div className="stat-foot">Waiting for approval</div></div>
        <div className="stat"><span className="stat-label">Issued</span><div className="stat-value">{counts.issued}</div><div className="stat-foot">Downloadable PDFs</div></div>
      </div>

      <div className="card">
        {/* Student certificates and academy certificates are kept apart. */}
        <div className="acct-tabs" role="tablist" aria-label="Certificate account type">
          <button
            type="button" role="tab" aria-selected={acctType === "student"}
            className={acctType === "student" ? "acct-tab active" : "acct-tab"}
            onClick={() => setAcctType("student")}
          >
            Student certificates
          </button>
          <button
            type="button" role="tab" aria-selected={acctType === "academy"}
            className={acctType === "academy" ? "acct-tab active" : "acct-tab"}
            onClick={() => setAcctType("academy")}
          >
            Academy certificates
          </button>
        </div>

        <div className="filter-row">
          <div className="field" style={{ flex: "1 1 240px" }}>
            <label>Search</label>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Student, course or certificate no…" />
          </div>
          <div className="field grow-0">
            <label>Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="issued">Issued</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div className="field grow-0">
            <label>Course</label>
            <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)}>
              <option value="">All courses</option>
              {courseOptions.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <Loading />
        ) : filtered.length === 0 ? (
          <Empty title="No requests in this view" note="Requests from the student portal appear here." />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{acctType === "academy" ? "Student / Academy" : "Student"}</th>
                  <th>Course</th>
                  <th>DOB</th>
                  <th>Requested</th>
                  <th>Certificate no</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                      <div className="cell-muted">{c.email}</div>
                      {c.academyName ? (
                        <span className="academy-chip">{c.academyName}</span>
                      ) : null}
                    </td>
                    <td>{c.course}</td>
                    <td>{c.dob || "—"}</td>
                    <td>{fmtDate(c.requestedAt)}</td>
                    <td>{c.certNo || <span className="cell-muted">auto</span>}</td>
                    <td><Badge status={c.status} /></td>
                    <td>
                      <div className="row-actions">
                        {c.status === "pending" && (
                          <>
                            <button className="btn btn-ok btn-sm" onClick={() => open(c)}>Approve</button>
                            <button className="btn btn-bad btn-sm" onClick={() => reject(c)}>Reject</button>
                          </>
                        )}
                        {c.status === "issued" && (
                          <>
                            <button className="btn btn-outline btn-sm" onClick={() => previewPng(c)}>Preview</button>
                            <button className="btn btn-primary btn-sm" onClick={() => downloadPdf(c)}>PDF</button>
                          </>
                        )}
                        {c.status === "rejected" && <span className="cell-muted">{c.rejectReason || "Rejected"}</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {target && (
        <Modal
          title="Approve certificate"
          subtitle={`${target.name} · ${target.email}`}
          onClose={() => setTarget(null)}
          footer={
            <>
              <button className="btn btn-outline" onClick={() => setTarget(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={approve} disabled={busy}>
                {busy ? "Generating PDF…" : "Approve & generate PDF"}
              </button>
            </>
          }
        >
          <div className="alert info">
            The name and course below are printed exactly as shown. Certificate number
            leave it empty to auto-generate one.
          </div>

          <div className="form-grid">
            <div className="field full">
              <label>Name on certificate</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="field full">
              <label>Course</label>
              <input value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} />
            </div>
            <div className="field full">
              <label>Issued by (provider line)</label>
              <input value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} />

              <label>Certificate design</label>
              <select value={form.template || ""} onChange={(e) => setForm({ ...form, template: e.target.value })}>
                <option value="">From the course (automatic)</option>
                <option value="oshas">Standard design (all other courses)</option>
                <option value="osheq">First Aid design (7 First Aid courses)</option>
              </select>
              <p className="cell-muted" style={{ fontSize: ".78rem", margin: "4px 0 0" }}>
                Picked from the course — First Aid uses the OSHEQ design, the rest use OSHAS.
              </p>
            </div>
            <div className="field">
              <label>Certificate number (optional)</label>
              <input value={form.certNo} onChange={(e) => setForm({ ...form, certNo: e.target.value })} placeholder="auto" />
            </div>
            <div className="field">
              <label>Issue date</label>
              <input type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} />
            </div>
          </div>
        </Modal>
      )}

      {viewer && (
        <Modal
          title={`Preview · ${viewer.certNo}`}
          onClose={() => { URL.revokeObjectURL(viewer.url); setViewer(null); }}
          footer={<button className="btn btn-outline" onClick={() => { URL.revokeObjectURL(viewer.url); setViewer(null); }}>Close</button>}
        >
          <img src={viewer.url} alt={`Certificate ${viewer.certNo}`} style={{ width: "100%", borderRadius: 10, border: "1px solid var(--line)" }} />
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
    </>
  );
}
