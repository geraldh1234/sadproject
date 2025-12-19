import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";

export default function StudentDashboard({ api }) {
  const navigate = useNavigate();
  const [summary, setSummary] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [enrolledSubjects, setEnrolledSubjects] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [canEnroll, setCanEnroll] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ current: "", newPass: "", confirm: "" });
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!api.studentToken) {
      navigate("/student-login");
    }
  }, [api.studentToken, navigate]);

  const loadSummary = async () => {
    if (!api.studentToken) return;
    try {
      const data = await api.request("/api/student/dashboard-summary", {
        token: api.studentToken,
      });
      setSummary(data);
    } catch (err) {
      console.error("Failed to load summary", err);
    }
  };

  const loadEnrolledSubjects = async () => {
    if (!api.studentToken) return;
    try {
      const data = await api.request("/api/grades/my/enrolled", {
        token: api.studentToken,
      });
      const subjects = data.enrolled_subjects || [];
      setEnrolledSubjects(subjects);
      
      // Check if student can enroll: all subjects must have grades and be PASSED
      // If any subject has N/A grade or FAILED/INC status, they cannot enroll
      const allPassed = subjects.length > 0 && subjects.every(
        s => s.numeric_grade !== null && s.numeric_grade !== undefined && 
             s.grade_status && s.grade_status.toUpperCase() === 'PASSED'
      );
      setCanEnroll(allPassed);
      
      // Store in api state so sidebar can access it
      if (api.setCanEnroll) {
        api.setCanEnroll(allPassed);
      }
    } catch (err) {
      console.error("Failed to load enrolled subjects", err);
      setEnrolledSubjects([]);
      setCanEnroll(false);
    }
  };

  const loadNotifications = async () => {
    if (!api.studentToken) return;
    try {
      const data = await api.request("/api/notifications", {
        token: api.studentToken,
      });
      const notifs = data.notifications || [];
      setNotifications(notifs);
      setUnreadCount(notifs.filter((n) => !n.is_read).length);
    } catch (err) {
      console.error("Failed to load notifications", err);
    }
  };

  const markAllAsRead = async () => {
    if (!api.studentToken) return;
    try {
      await api.request("/api/notifications/mark-read", {
        method: "POST",
        token: api.studentToken,
        body: { all: true },
      });
      loadNotifications(); // Reload to update the counter
    } catch (err) {
      console.error("Failed to mark notifications as read", err);
    }
  };

  const toggleNotifications = async () => {
    const wasOpen = showNotifications;
    setShowNotifications(!showNotifications);
    if (!wasOpen) {
      // Opening the sidebar - load notifications first, then mark all as read
      await loadNotifications();
      await markAllAsRead();
    }
  };

  useEffect(() => {
    if (api.studentToken) {
      loadSummary();
      loadNotifications();
      loadEnrolledSubjects();
    }
  }, [api.studentToken]);

  const logout = () => {
    api.setStudentToken("");
    navigate("/student-login");
  };

  const changePassword = async () => {
    setPasswordError("");
    setPasswordSuccess("");
    if (!passwordForm.current || !passwordForm.newPass || !passwordForm.confirm) {
      setPasswordError("All fields are required.");
      return;
    }
    if (passwordForm.newPass !== passwordForm.confirm) {
      setPasswordError("New passwords do not match.");
      return;
    }
    if (passwordForm.newPass.length < 6) {
      setPasswordError("New password must be at least 6 characters.");
      return;
    }
    try {
      await api.request("/api/auth/change-password", {
        method: "POST",
        token: api.studentToken,
        body: {
          current_password: passwordForm.current,
          new_password: passwordForm.newPass,
        },
      });
      setPasswordSuccess("Password changed successfully!");
      setPasswordForm({ current: "", newPass: "", confirm: "" });
      setTimeout(() => setShowChangePassword(false), 1500);
    } catch (err) {
      setPasswordError(err.message || "Failed to change password.");
    }
  };

  if (!api.studentToken) {
    return null; // Will redirect
  }

  return (
    <div style={{ position: "relative" }}>
      {/* Notifications Sidebar */}
      {showNotifications && (
        <>
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              background: "rgba(0,0,0,0.3)",
              zIndex: 998,
            }}
            onClick={() => setShowNotifications(false)}
          />
          <div
            className="notifications-sidebar"
            style={{
              position: "fixed",
              top: 0,
              right: 0,
              width: "400px",
              height: "100%",
              background: "white",
              boxShadow: "-2px 0 8px rgba(0,0,0,0.1)",
              zIndex: 999,
              overflowY: "auto",
              padding: "20px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2>Notifications</h2>
              <button
                onClick={() => setShowNotifications(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  fontSize: "24px",
                  cursor: "pointer",
                  padding: "0",
                  width: "30px",
                  height: "30px",
                }}
              >
                ×
              </button>
            </div>
            <button
              onClick={loadNotifications}
              style={{ marginBottom: 16, padding: "8px 16px", fontSize: "14px" }}
            >
              Refresh
            </button>
            {notifications.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: "12px",
                      background: n.is_read ? "#f9fafb" : "#eff6ff",
                      border: `1px solid ${n.is_read ? "#e5e7eb" : "#bfdbfe"}`,
                      borderRadius: "6px",
                    }}
                  >
                    <div style={{ fontWeight: "600", marginBottom: "4px" }}>{n.title || "Notification"}</div>
                    <div style={{ fontSize: "14px", color: "#6b7280", marginBottom: "4px" }}>{n.message}</div>
                    <div style={{ fontSize: "12px", color: "#9ca3af" }}>
                      {new Date(n.created_at).toLocaleString('en-PH', { 
                        year: 'numeric', 
                        month: '2-digit', 
                        day: '2-digit', 
                        hour: '2-digit', 
                        minute: '2-digit',
                        hour12: false 
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="info">No notifications.</div>
            )}
          </div>
        </>
      )}

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2>Student Dashboard</h2>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <button
              onClick={toggleNotifications}
              style={{
                background: "transparent",
                border: "1px solid var(--border)",
                color: "#1b1f1a",
                padding: "8px 12px",
                position: "relative",
                fontSize: "20px",
              }}
              title="Notifications"
            >
              🔔
              {unreadCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: "-4px",
                    right: "-4px",
                    background: "#d32f2f",
                    color: "white",
                    borderRadius: "50%",
                    width: "20px",
                    height: "20px",
                    fontSize: "12px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </button>
            <button onClick={() => setShowChangePassword(true)} style={{ background: "#6b7280" }}>
              Change Password
            </button>
            <button onClick={logout} style={{ background: "#d32f2f" }}>
              Logout
            </button>
          </div>
        </div>

        {/* Student Info Banner */}
        {summary && (
          <div style={{ 
            background: "#f0f9ff", 
            border: "1px solid #bae6fd", 
            borderRadius: "8px", 
            padding: "12px 16px", 
            marginBottom: "20px",
            fontSize: "14px",
            color: "#0369a1"
          }}>
            <strong>Student:</strong> {summary.full_name || `${summary.first_name || ''} ${summary.last_name || ''}`.trim() || '-'} | 
            <strong> Course:</strong> {summary.course_code || '-'} - {summary.course_name || '-'} | 
            <strong> Status:</strong> <span style={{ textTransform: 'uppercase', fontWeight: 'bold' }}>{summary.academic_status || 'REGULAR'}</span>
          </div>
        )}

        <div className="section">
          <h3>Overview</h3>
          <button onClick={loadSummary}>Refresh</button>
          {summary && (
            <div>
              <div className="stat-grid">
                <div className="stat-card">
                  <div className="pill">Student ID</div>
                  <div style={{ fontSize: 18, marginTop: 6 }}>{summary.student_id || "-"}</div>
                </div>
                <div className="stat-card">
                  <div className="pill">Status</div>
                  <div style={{ fontSize: 20, marginTop: 6 }}>
                    {summary.enrollment_status || "-"}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="pill">GPA</div>
                  <div style={{ fontSize: 20, marginTop: 6 }}>{summary.gpa ?? "-"}</div>
                </div>
                <div className="stat-card">
                  <div className="pill">Units</div>
                  <div style={{ fontSize: 20, marginTop: 6 }}>{summary.total_units ?? "-"}</div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="section">
          <h3>Enrolled Subjects (Current Semester)</h3>
          <button onClick={loadEnrolledSubjects}>Refresh</button>
          {enrolledSubjects.length > 0 ? (
            <table className="table" style={{ marginTop: 16 }}>
              <thead>
                <tr>
                  <th>Subject Code</th>
                  <th>Subject Title</th>
                  <th>Units</th>
                  <th>Grade</th>
                  <th>Remark</th>
                </tr>
              </thead>
              <tbody>
                {enrolledSubjects.map((subject) => (
                  <tr key={subject.subject_id}>
                    <td>{subject.subject_code || "-"}</td>
                    <td>{subject.subject_title || "-"}</td>
                    <td>{subject.units || "-"}</td>
                    <td>{subject.numeric_grade !== null && subject.numeric_grade !== undefined ? subject.numeric_grade : "N/A"}</td>
                    <td>{subject.grade_status || "N/A"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="info" style={{ marginTop: 16 }}>No enrolled subjects found for the current semester.</div>
          )}
        </div>
        {api.error && <div className="error">{api.error}</div>}
      </div>

      {/* Change Password Modal */}
      {showChangePassword && (
        <div className="modal-overlay" onClick={() => setShowChangePassword(false)}>
          <div className="modal-dialog" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Change Password</h3>
              <button className="modal-close-btn" onClick={() => setShowChangePassword(false)}>×</button>
            </div>
            <div className="modal-body">
              <label>Current Password</label>
              <input
                type="password"
                value={passwordForm.current}
                onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                style={{ width: "100%" }}
              />
              <label>New Password</label>
              <input
                type="password"
                value={passwordForm.newPass}
                onChange={(e) => setPasswordForm({ ...passwordForm, newPass: e.target.value })}
                style={{ width: "100%" }}
              />
              <label>Confirm New Password</label>
              <input
                type="password"
                value={passwordForm.confirm}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
                style={{ width: "100%" }}
              />
              {passwordError && <div className="error">{passwordError}</div>}
              {passwordSuccess && <div className="success">{passwordSuccess}</div>}
              <button onClick={changePassword} style={{ width: "100%", marginTop: 16 }}>
                Change Password
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

