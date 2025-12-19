import { useState } from "react";
import { useNavigate } from "react-router-dom";

export default function NewEnrolleeLogin({ api }) {
  const navigate = useNavigate();
  const [codePayload, setCodePayload] = useState({
    enrollment_code: "",
    full_name: "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const validateAndProceed = async () => {
    setError("");
    if (!codePayload.enrollment_code || !codePayload.full_name) {
      setError("Enrollment code and full name are required.");
      return;
    }

    setLoading(true);
    try {
      const res = await api.request("/api/enrollee/validate-code", {
        method: "POST",
        body: {
          enrollment_code: codePayload.enrollment_code,
          full_name: codePayload.full_name,
        },
      });

      if (res.valid && res.enrollee) {
        // Store enrollee info for enrollment flow
        api.setEnrolleeData({
          id: res.enrollee.id,
          name: res.enrollee.full_name,
          email: res.enrollee.email,
        });
        // Navigate to enrollment page
        navigate("/enrollee");
      } else {
        setError(res.message || "Validation failed");
      }
    } catch (err) {
      setError(err.message || "Failed to validate enrollment code");
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === "Enter") {
      validateAndProceed();
    }
  };

  return (
    <div className="login-page">
      <div className="login-container">
        <div className="login-header">
          <h1>New Enrollee Login</h1>
          <p>PTC Econnect - Enrollment Portal</p>
        </div>
        <div className="login-card">
          <p className="info" style={{ marginBottom: 20, fontSize: 14, lineHeight: 1.6 }}>
            Enter your <strong>enrollment code</strong> and <strong>full name</strong> to proceed with enrollment. 
            Check your <strong>email</strong> for the enrollment code.
            
          </p>
          <label>Enrollment Code *</label>
          <input
            value={codePayload.enrollment_code}
            onChange={(e) =>
              setCodePayload({ ...codePayload, enrollment_code: e.target.value })
            }
            onKeyPress={handleKeyPress}
            placeholder="e.g., 25PTC00001"
            required
          />
          <label>Full Name *</label>
          <input
            value={codePayload.full_name}
            onChange={(e) => setCodePayload({ ...codePayload, full_name: e.target.value })}
            onKeyPress={handleKeyPress}
            placeholder="Must exactly match database records"
            required
          />
          <button 
            onClick={validateAndProceed} 
            className="login-button"
            disabled={loading}
          >
            {loading ? "Validating..." : "Proceed to Enrollment"}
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

