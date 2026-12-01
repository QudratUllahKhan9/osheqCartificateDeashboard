import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { adminAuth } from "./api";

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(adminAuth.admin());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // A token without a stored profile means a stale session.
    if (!adminAuth.token()) setAdmin(null);
    setReady(true);
  }, []);

  const value = useMemo(() => ({
    admin,
    isLoggedIn: Boolean(adminAuth.token()),
    login: (token, profile) => { adminAuth.set(token, profile); setAdmin(profile); },
    logout: () => { adminAuth.clear(); setAdmin(null); },
  }), [admin]);

  return <AuthCtx.Provider value={{ ...value, ready }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
