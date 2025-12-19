import { useMemo } from "react";
import { Routes, Route, NavLink, useLocation, Navigate } from "react-router-dom";
import useApiState from "./hooks/useApiState";
import LandingPage from "./pages/LandingPage";
import AdminLogin from "./pages/AdminLogin";
import StudentLogin from "./pages/StudentLogin";
import NewEnrolleeLogin from "./pages/NewEnrolleeLogin";
import AdminDashboard from "./pages/AdminDashboard";
import StudentDashboard from "./pages/StudentDashboard";
import NewEnrolleeDashboard from "./pages/NewEnrolleeDashboard";
import AdminPayments from "./pages/AdminPayments";
import EnrolleeFlow from "./pages/EnrolleeFlow";
import Grades from "./pages/Grades";
import StudentEnrollment from "./pages/StudentEnrollment";

const adminTabs = [
  { path: "/admin-payments", label: "Payments" },
];

const studentTabs = [
  { path: "/student-enrollment", label: "Enrollment" },
];

function AppLayout({ children, api, showSidebar = false }) {
  const location = useLocation();
  const isAdmin = location.pathname === "/admin" || location.pathname === "/admin-payments" || (location.pathname === "/grades" && api.adminToken);
  const isStudent = location.pathname === "/student" || (location.pathname === "/student-enrollment" && api.studentToken && !api.adminToken);
  const isEnrollee = location.pathname === "/enrollee" || location.pathname === "/new-enrollee";
  const tabs = isAdmin ? adminTabs : isStudent ? studentTabs : [];

  if (!showSidebar) {
    return <div className="full-page">{children}</div>;
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <h2>PTC Econnect</h2>
        <nav className="nav">
          {isAdmin && (
            <>
              <NavLink to="/admin" className="nav-link">
                Dashboard
              </NavLink>
              {tabs.map((t) => (
                <NavLink key={t.path} to={t.path} className="nav-link">
                  {t.label}
                </NavLink>
              ))}
            </>
          )}
          {isStudent && (
            <>
              <NavLink to="/student" className="nav-link">
                Dashboard
              </NavLink>
              {api.canEnroll ? (
                tabs.map((t) => (
                  <NavLink key={t.path} to={t.path} className="nav-link">
                    {t.label}
                  </NavLink>
                ))
              ) : (
                <div 
                  className="nav-link" 
                  style={{ 
                    color: '#999', 
                    cursor: 'not-allowed',
                    opacity: 0.6 
                  }}
                  title="Complete all subjects with passing grades to access enrollment"
                >
                  Enrollment (Locked)
                </div>
              )}
            </>
          )}
          {isEnrollee && (
            <NavLink to="/new-enrollee" className="nav-link">
              Enrollment
            </NavLink>
          )}
        </nav>
        <div className="section" style={{ borderTop: "1px solid rgba(0,0,0,0.05)", marginTop: 16 }}>
          <NavLink to="/" className="nav-link" style={{ textAlign: "center", marginTop: 8 }}>
            ← Back to Home
          </NavLink>
        </div>
      </aside>

      <div className="content">
        <main className="main">{children}</main>
      </div>
    </div>
  );
}

export default function App() {
  const api = useApiState();
  const location = useLocation();
  const showSidebar = location.pathname !== "/" && 
                      location.pathname !== "/admin-login" && 
                      location.pathname !== "/student-login" &&
                      location.pathname !== "/new-enrollee-login";

  return (
    <AppLayout api={api} showSidebar={showSidebar}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/admin-login" element={<AdminLogin api={api} />} />
        <Route path="/student-login" element={<StudentLogin api={api} />} />
        <Route path="/new-enrollee-login" element={<NewEnrolleeLogin api={api} />} />
        <Route path="/new-enrollee" element={<Navigate to="/new-enrollee-login" replace />} />
        <Route path="/admin" element={<AdminDashboard api={api} />} />
        <Route path="/student" element={<StudentDashboard api={api} />} />
        <Route path="/enrollee" element={<EnrolleeFlow api={api} />} />
        <Route path="/admin-payments" element={<AdminPayments api={api} />} />
        <Route path="/grades" element={<Grades api={api} />} />
        <Route path="/student-enrollment" element={<StudentEnrollment api={api} />} />
      </Routes>
    </AppLayout>
  );
}

