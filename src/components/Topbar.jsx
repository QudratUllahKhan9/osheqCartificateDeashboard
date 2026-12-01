import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";

const TITLES = {
  "/": ["Dashboard", "Overview of registrations, certificates and academies."],
  "/students": ["Students", "Approve registrations, edit details and manage accounts."],
  "/certificates": ["Certificates", "Review requests, approve and issue PDF certificates."],
  "/academies": ["Academies", "Manage partner academies and their contact details."],
  "/reports": ["Reports", "Aggregate numbers and CSV exports."],
  "/settings": ["Settings", "Backend status and environment reference."],
};

export default function Topbar({ onMenu }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { admin } = useAuth();
  const [q, setQ] = useState("");

  const [title, subtitle] = TITLES[pathname] ||
    (pathname.startsWith("/students/") ? ["Student profile", "Full record and certificate history."] : ["Dashboard", ""]);

  useEffect(() => { setQ(""); }, [pathname]);

  const submit = (e) => {
    e.preventDefault();
    if (q.trim()) navigate(`/students?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <header className="topbar">
      <button className="icon-btn hamburger" onClick={onMenu} aria-label="Toggle menu">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
      </button>

      <div className="topbar-title">
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>

      <div className="topbar-actions">
        <form className="searchbox" onSubmit={submit}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ color: "var(--ink-4)" }}>
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search students…" aria-label="Search students" />
        </form>

        <button className="icon-btn" onClick={() => navigate("/certificates")} aria-label="Pending certificates">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
            <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M13.7 21a2 2 0 0 1-3.4 0" />
          </svg>
          <span className="dot" />
        </button>

        <div className="profile" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div className="avatar">{String((admin && admin.email) || "OS").slice(0, 2).toUpperCase()}</div>
        </div>
      </div>
    </header>
  );
}
