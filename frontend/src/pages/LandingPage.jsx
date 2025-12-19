import { useNavigate } from "react-router-dom";

export default function LandingPage() {
  const navigate = useNavigate();

  return (
    <div className="landing-page">
      <div className="landing-container">
        <div className="landing-header">
          <h1 className="landing-title">PTC Econnect</h1>
          <p className="landing-subtitle">Your Gateway to Smart and Seamless Enrollment </p>
        </div>

        <div className="dashboard-cards">
          <div className="dashboard-card" onClick={() => navigate("/admin-login")}>
            <div className="card-icon">👨‍💼</div>
            <h3>Admin Dashboard</h3>
            <p>This is for PTC Administrators only</p>
            <button className="card-button">Login as Admin</button>
          </div>

          <div className="dashboard-card" onClick={() => navigate("/student-login")}>
            <div className="card-icon">🎓</div>
            <h3>Student Dashboard</h3>
            <p>This is for PTC Students only who are already enrolled. </p>
            <button className="card-button">Login as Student</button>
          </div>

          <div className="dashboard-card" onClick={() => navigate("/new-enrollee-login")}>
            <div className="card-icon">📝</div>
            <h3>New Enrollee</h3>
            <p>This is for Incoming First-time Applicants who passed the entrance exam.</p>
            <button className="card-button">Start Enrollment</button>
          </div>
        </div>

        <div className="landing-footer">
          <p>PTC - Pateros Technological College</p>
        </div>
      </div>
    </div>
  );
}

