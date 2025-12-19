import { useState } from "react";
import { useNavigate } from "react-router-dom";

export default function AdminLogin({ api }) {
  const navigate = useNavigate();
  const [adminEmail, setAdminEmail] = useState("admin@econnect.com");
  const [adminPassword, setAdminPassword] = useState("");
  const [error, setError] = useState("");

  const login = async () => {
    setError("");
    try {
      const res = await api.request("/api/auth/login", {
        method: "POST",
        body: { email: adminEmail, password: adminPassword },
      });
      api.setAdminToken(res.token);
      // Redirect to dashboard after successful login
      navigate("/admin");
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
          <h1>Admin Login</h1>
          <p>PTC Econnect - Administrative Portal</p>
        </div>
        <div className="login-card">
          <label>Email</label>
          <input
            type="email"
            value={adminEmail}
            onChange={(e) => setAdminEmail(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder="Enter your email"
          />
          <label>Password</label>
          <input
            type="password"
            value={adminPassword}
            onChange={(e) => setAdminPassword(e.target.value)}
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

