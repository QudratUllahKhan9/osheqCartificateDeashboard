import { useEffect, useState } from "react";
import { api, API_BASE } from "../api";
import { useAuth } from "../AuthContext";
import { Alert, Loading } from "../ui";

export default function Settings() {
  const { admin, logout } = useAuth();
  const [health, setHealth] = useState(null);
  const [provider, setProvider] = useState("");
  const [savedProvider, setSavedProvider] = useState("");
  const [pMsg, setPMsg] = useState("");
  const [pErr, setPErr] = useState("");
  const [pBusy, setPBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.health()
      .then((r) => { setHealth(r); if (r.provider) { setProvider(r.provider); setSavedProvider(r.provider); } })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    api.config()
      .then((r) => { setProvider(r.provider || ""); setSavedProvider(r.provider || ""); })
      .catch(() => {});
  }, []);

  const saveProvider = async () => {
    setPBusy(true); setPErr(""); setPMsg("");
    try {
      const r = await api.saveConfig({ provider: provider.trim() });
      setProvider(r.provider); setSavedProvider(r.provider);
      setPMsg("Provider name saved — new certificates will print this name.");
      setHealth((h) => (h ? { ...h, provider: r.provider } : h));
    } catch (e) { setPErr(e.message); }
    finally { setPBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h3>Settings</h3>
          <p>Backend status aur environment reference.</p>
        </div>
        <div className="page-head-actions">
          <button className="btn btn-bad" onClick={logout}>Log out</button>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>

      <div className="kv-grid" style={{ marginBottom: 16 }}>
        <div className="kv"><span>Admin account</span><strong>{admin && admin.email}</strong></div>
        <div className="kv"><span>API base URL</span><strong style={{ fontSize: 11 }}>{API_BASE}</strong></div>
        <div className="kv"><span>API version</span><strong>{health ? health.version : "—"}</strong></div>
      </div>

      <div className="card">
        <div className="card-head">
          <div><h4>Backend health</h4><p>Live status of the unified API.</p></div>
        </div>
        {loading ? <Loading /> : health ? (
          <div className="table-wrap">
            <table className="data-table" style={{ minWidth: 420 }}>
              <tbody>
                <tr><td><strong>Status</strong></td><td><span className="badge issued">online</span></td></tr>
                <tr><td><strong>Uptime</strong></td><td>{health.uptime}s</td></tr>
                <tr><td><strong>Database</strong></td><td>{health.store === "mongodb" ? "MongoDB" : "JSON file (data/db.json)"}</td></tr>
                <tr><td><strong>Email</strong></td><td>{health.mailer === "smtp" ? "SMTP configured" : "Outbox file (SMTP not set)"}</td></tr>
                <tr><td><strong>PDF renderer</strong></td><td>{health.renderer}</td></tr>
                <tr><td><strong>Cloudinary</strong></td><td>{health.cloudinary ? "Configured" : "Not configured (files stay local)"}</td></tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty"><b>Backend not reachable</b>Check the API URL and the server.</div>
        )}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h4>Certificate provider</h4>
            <p>The company name printed under “IN ASSOCIATION WITH…” on the certificate.</p>
          </div>
        </div>
        <div className="card-body">
          <Alert kind="error">{pErr}</Alert>
          <Alert kind="ok">{pMsg}</Alert>
          <div className="field full">
            <label>Provider name (certificate line)</label>
            <input
              value={provider}
              maxLength={90}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="e.g. JK Safety Solutions Pvt Ltd."
            />
            <div className="cell-muted" style={{ marginTop: 6 }}>
              Currently saved: <b>{savedProvider || "—"}</b> · this name is used when a new certificate is made.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <button className="btn btn-primary" onClick={saveProvider} disabled={pBusy || !provider.trim() || provider.trim() === savedProvider}>
              {pBusy ? "Saving…" : "Save provider name"}
            </button>
            <button className="btn btn-outline" onClick={() => setProvider(savedProvider)} disabled={pBusy || provider === savedProvider}>
              Reset
            </button>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div><h4>Environment variables</h4><p>Set these values in the backend <code>.env</code>.</p></div>
        </div>
        <div className="card-body">
          <pre style={{ margin: 0, fontSize: 11.5, lineHeight: 1.75, color: "var(--ink-2)", overflowX: "auto" }}>
{`PORT=5000

# ---- YOUR DOMAIN (only place to change it) ----
BASE_DOMAIN=https://oshas.us
API_URL=https://oshas.us
VERIFY_BASE_URL=                    # default: <BASE_DOMAIN>/verify
CORS_ORIGINS=http://localhost:3000,http://localhost:3001
ALLOW_ALL_ORIGINS=false

JWT_SECRET=<long random string>
ADMIN_KEY=osheq-admin-2026
ADMIN_EMAIL=admin@osheq.us
ADMIN_PASSWORD=osheq-admin-2026

MONGO_URI=                          # khali = JSON file store
SMTP_HOST=                          # khali = mail outbox file
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
MAIL_FROM="OSHEQ Certification <no-reply@oshas.us>"

CERT_PROVIDER=                      # Can also be changed from Settings
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=`}
          </pre>
        </div>
      </div>
    </>
  );
}
