import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { api } from "../api";
import { initials } from "../ui";

const ICONS = {
  grid: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <rect x="3" y="3" width="7" height="7" rx="1.6" /><rect x="14" y="3" width="7" height="7" rx="1.6" />
      <rect x="3" y="14" width="7" height="7" rx="1.6" /><rect x="14" y="14" width="7" height="7" rx="1.6" />
    </svg>
  ),
  users: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  award: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="5.2" /><path d="M8.4 12.6 7 22l5-2.6L17 22l-1.4-9.4" />
    </svg>
  ),
  building: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 21h18M5 21V6l7-3 7 3v15" /><path d="M9 10h1M14 10h1M9 14h1M14 14h1" />
    </svg>
  ),
  chart: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  ),
  gear: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
    </svg>
  ),
};

export default function Sidebar({ open, onNavigate }) {
  const { admin, logout } = useAuth();
  const [counts, setCounts] = useState({ pendingRegistrations: 0, pendingCertificates: 0 });

  useEffect(() => {
    let alive = true;
    api.stats()
      .then((r) => { if (alive) setCounts(r.stats || {}); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const items = [
    { to: "/", label: "Dashboard", icon: ICONS.grid },
    { to: "/students", label: "Students", icon: ICONS.users, count: counts.pendingRegistrations },
    { to: "/certificates", label: "Certificates", icon: ICONS.award, count: counts.pendingCertificates },
    { to: "/academies", label: "Academy Accounts", icon: ICONS.building, count: 0 },
    { to: "/academy-groups", label: "Academy Students", icon: ICONS.users },
    { to: "/academy-directory", label: "Academy Directory", icon: ICONS.building },
    { to: "/reports", label: "Reports", icon: ICONS.chart },
  ];

  return (
    <aside className={`sidebar ${open ? "open" : ""}`}>
      <div className="brand">
        <div className="brand-mark">O</div>
        <div className="brand-text">
          <h1>OSHEQ</h1>
          <span>Admin Console</span>
        </div>
      </div>

      <div className="nav-label">Main menu</div>
      <nav className="nav-group">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            onClick={onNavigate}
            className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
          >
            <span className="nav-icon">{item.icon}</span>
            <span>{item.label}</span>
            {item.count > 0 && <span className="nav-count">{item.count}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <div className="nav-label">System</div>
        <nav className="nav-group">
          <NavLink
            to="/settings"
            onClick={onNavigate}
            className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
          >
            <span className="nav-icon">{ICONS.gear}</span>
            <span>Settings</span>
          </NavLink>
        </nav>

        <div className="admin-card">
          <div className="avatar">{initials((admin && admin.email) || "OS")}</div>
          <div className="admin-meta">
            <strong>{admin && admin.name ? admin.name : "Administrator"}</strong>
            <span>{admin && admin.email ? admin.email : "admin"}</span>
          </div>
          <button className="logout-btn" onClick={logout} title="Log out">Exit</button>
        </div>
      </div>
    </aside>
  );
}
