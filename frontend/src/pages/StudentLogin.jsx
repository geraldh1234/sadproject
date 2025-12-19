import { useState } from "react";
import { useNavigate } from "react-router-dom";

export default function StudentLogin({ api }) {
  const navigate = useNavigate();
  const [studentId, setStudentId] = useState("");
  const [studentPassword, setStudentPassword] = useState("");
  const [error, setError] = useState("");

  const login = async () => {
    setError("");
    if (!studentId || !studentPassword) {
      setError("Student ID and password are required.");
      return;
    }
    try {
      const res = await api.request("/api/auth/login-student-id", {
        method: "POST",
        body: { student_id: studentId, password: studentPassword },
      });
      api.setStudentToken(res.token);
      // Redirect to dashboard after successful login
      navigate("/student");
    } catch (err) {
      setError(err.message || "Login failed. Please check your credentials.");
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === "Enter") {
      login();
    }
  };

  return (
    <div className="login-page">
      <div className="login-container">
        <div className="login-header">
          <h1>Student Login</h1>
          <p>PTC Econnect - Student Portal</p>
        </div>
        <div className="login-card">
          <label>Student ID</label>
          <input
            value={studentId}
            onChange={(e) => setStudentId(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder="e.g., 25IT00001"
          />
          <label>Password</label>
          <input
            type="password"
            value={studentPassword}
            onChange={(e) => setStudentPassword(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder="Enter your password"
          />
          <button onClick={login} className="login-button">
            Login
          </button>
          {error && <div className="error">{error}</div>}
          <div className="login-footer">
            <a href="/" className="back-link">
              ← Back to Home
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

