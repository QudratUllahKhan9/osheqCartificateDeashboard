import { useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";

export default function Layout() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="shell">
      <Sidebar open={menuOpen} onNavigate={() => setMenuOpen(false)} />

      <div className="shell-main">
        <Topbar onMenu={() => setMenuOpen((v) => !v)} menuOpen={menuOpen} />

        <div className="content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
