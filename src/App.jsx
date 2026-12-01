import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./AuthContext";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Registrations from "./pages/Registrations";
import StudentDetails from "./pages/StudentDetails";
import Certificates from "./pages/Certificates";
import Academies from "./pages/Academies";
import AcademyGroups from "./pages/AcademyGroups";
import AcademyAccounts from "./pages/AcademyAccounts";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";

function Guard({ children }) {
  const { isLoggedIn, ready } = useAuth();
  if (!ready) return null;
  if (!isLoggedIn) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route
            element={
              <Guard>
                <Layout />
              </Guard>
            }
          >
            <Route path="/" element={<Dashboard />} />
            <Route path="/students" element={<Registrations />} />
            <Route path="/students/:id" element={<StudentDetails />} />
            <Route path="/certificates" element={<Certificates />} />
            <Route path="/academies" element={<AcademyAccounts />} />
            <Route path="/academy-groups" element={<AcademyGroups />} />
            <Route path="/academy-directory" element={<Academies />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
