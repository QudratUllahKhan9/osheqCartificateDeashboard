/** Admin API client — one place for the base URL, the JWT and every call. */
/**
 * Backend base URL — never hardcoded to a demo host.
 *   dev        : .env.development  REACT_APP_API_URL=http://localhost:5000
 *   production : REACT_APP_API_URL (e.g. https://oshas.us)
 *                empty  -> same origin as the site (API served under /api)
 */
const ENV_API = (process.env.REACT_APP_API_URL || "").trim().replace(/\/+$/, "");
export const API_BASE = ENV_API || (
  process.env.NODE_ENV === "production" && typeof window !== "undefined"
    ? window.location.origin
    : "http://localhost:5000"
);

export const apiUrl = (p) => `${API_BASE}${p.startsWith("/") ? p : "/" + p}`;

const TOKEN_KEY = "osheq_admin_token";
const ADMIN_KEY = "osheq_admin_info";

export const adminAuth = {
  token: () => localStorage.getItem(TOKEN_KEY) || "",
  admin: () => {
    try { return JSON.parse(localStorage.getItem(ADMIN_KEY) || "null"); } catch { return null; }
  },
  set: (token, admin) => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(ADMIN_KEY, JSON.stringify(admin || {}));
  },
  clear: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ADMIN_KEY);
  },
};

async function request(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (adminAuth.token()) headers.Authorization = `Bearer ${adminAuth.token()}`;

  const res = await fetch(apiUrl(path), {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });

  let data = null;
  try { data = await res.json(); } catch { data = null; }

  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    if (res.status === 401) adminAuth.clear();
    throw err;
  }
  return data;
}

export const api = {
  health: () => request("/api/health"),
  login: (email, password) => request("/api/admin/login", { method: "POST", body: { email, password } }),

  stats: () => request("/api/admin/stats"),
  /* Academy-wise grouping: har academy ke neeche us ke students + certificates. */
  academyGroups: (withStudents) => request(`/api/admin/academy-groups${withStudents ? "?withStudents=1" : ""}`),
  config: () => request("/api/config"),
  saveConfig: (body) => request("/api/admin/config", { method: "PUT", body }),
  courses: () => request("/api/courses"),

  /* Server-side paging + search: the API returns one page (default 25) plus
     { total, page, pages, counts }. Old call sites still work because the
     rows keep arriving under the same `registrations` key. */
  registrations: (status, type, opts = {}) => {
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (type) q.set("type", type);
    if (opts.q) q.set("q", opts.q);
    if (opts.page) q.set("page", opts.page);
    if (opts.limit) q.set("limit", opts.limit);
    return request(`/api/registrations${q.toString() ? "?" + q.toString() : ""}`);
  },
  createRegistration: (body) => request("/api/registrations", { method: "POST", body }),
  registration: (id) => request(`/api/registrations/${id}`),
  updateRegistration: (id, patch) => request(`/api/registrations/${id}`, { method: "PUT", body: patch }),
  deleteRegistration: (id) => request(`/api/registrations/${id}`, { method: "DELETE" }),
  approveRegistration: (id, password) =>
    request(`/api/registrations/${id}/approve`, { method: "POST", body: { password: password || "" } }),
  rejectRegistration: (id, reason) =>
    request(`/api/registrations/${id}/reject`, { method: "POST", body: { reason } }),

  certificates: (status, type, opts = {}) => {
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (type) q.set("type", type);
    if (opts.q) q.set("q", opts.q);
    if (opts.page) q.set("page", opts.page);
    if (opts.limit) q.set("limit", opts.limit);
    return request(`/api/certificates${q.toString() ? "?" + q.toString() : ""}`);
  },
  approveCertificate: (id, patch) => request(`/api/certificates/${id}/approve`, { method: "POST", body: patch || {} }),
  rejectCertificate: (id, reason) => request(`/api/certificates/${id}/reject`, { method: "POST", body: { reason } }),

  academies: (params) => {
    const q = new URLSearchParams();
    for (const k of ["q", "city", "status", "page", "limit"]) {
      if (params && params[k] !== undefined && params[k] !== "") q.set(k, params[k]);
    }
    return request(`/api/academies${q.toString() ? "?" + q.toString() : ""}`);
  },
  academyDetail: (id) => request(`/api/academies/${id}`),
  createAcademy: (body) => request("/api/academies", { method: "POST", body }),
  updateAcademy: (id, body) => request(`/api/academies/${id}`, { method: "PUT", body }),
  deleteAcademy: (id) => request(`/api/academies/${id}`, { method: "DELETE" }),
};
