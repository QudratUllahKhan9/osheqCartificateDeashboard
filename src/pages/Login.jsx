import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, API_BASE } from "../api";
import { useAuth } from "../AuthContext";
import "../App.css";

export default function Login() {
  const navigate = useNavigate();
  const { login, isLoggedIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (isLoggedIn) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const r = await api.login(email.trim().toLowerCase(), password);
      login(r.token, r.admin);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message || "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  /* ONE <form> only — a nested form makes the browser drop the inner submit. */
  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit} noValidate>
        <div className="login-brand">
          <div className="brand-mark">O</div>
          <div className="brand-text">
            <h1>OSHEQ</h1>
            <span>Admin Console</span>
          </div>
        </div>

        <h2>Admin sign in</h2>
        <p>Approve applications and issue certificates.</p>

        <div className="login-fields">
          <div className="field">
            <label htmlFor="admin-email">Email</label>
            <input
              id="admin-email"
              name="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              placeholder="admin@osheq.us"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="admin-password">Password</label>
            <div className="pw-wrap">
              <input
                id="admin-password"
                name="password"
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? "HIDE" : "SHOW"}
              </button>
            </div>
          </div>

          {error && <div className="alert error" style={{ marginBottom: 0 }}>{error}</div>}

          <button className="btn btn-primary btn-block" type="submit" disabled={busy} style={{ height: 42 }}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </div>

        <div className="login-hint">
          Default credentials come from the backend <code>.env</code>
          (<code>ADMIN_EMAIL</code> / <code>ADMIN_PASSWORD</code>).
          <br />
          API: <code>{API_BASE}</code>
        </div>
      </form>
    </div>
  );
}
