import { useState } from "react";
import { useNavigate } from "react-router-dom";

export default function NewEnrolleeDashboard({ api }) {
  const navigate = useNavigate();
  const [codePayload, setCodePayload] = useState({
    enrollment_code: "",
    full_name: "",
  });
  const [validateResult, setValidateResult] = useState(null);
  const [error, setError] = useState("");

  const validateAndProceed = async () => {
    setError("");
    if (!codePayload.enrollment_code || !codePayload.full_name) {
      setError("Enrollment code and name are required.");
      return;
    }

    try {
      const res = await api.request("/api/enrollee/validate-code", {
        method: "POST",
        body: {
          enrollment_code: codePayload.enrollment_code,
          full_name: codePayload.full_name,
        },
      });

      if (res.valid && res.enrollee) {
        setValidateResult(res);
        // Store enrollee info for enrollment flow
        api.setEnrolleeData({
          id: res.enrollee.id,
          name: res.enrollee.full_name,
          email: res.enrollee.email, // Use email from database
        });
        // Navigate to enrollment page
        navigate("/enrollee");
      } else {
        setError(res.message || "Validation failed");
      }
    } catch (err) {
      setError(err.message || "Failed to validate enrollment code");
    }
  };

  return (
    <div className="card">
      <h2>New Enrollee Dashboard</h2>
      <div className="section">
        <h3>Enrollment Code Login</h3>
        <p className="info">
          Enter your <strong>enrollment code</strong> and <strong>full name</strong> to proceed. 
          Both must match the records in our database.
        </p>
        <label>Enrollment Code *</label>
        <input
          value={codePayload.enrollment_code}
          onChange={(e) =>
            setCodePayload({ ...codePayload, enrollment_code: e.target.value })
          }
          placeholder="e.g., 25PTC00001"
          required
        />
        <label>Full Name *</label>
        <input
          value={codePayload.full_name}
          onChange={(e) => setCodePayload({ ...codePayload, full_name: e.target.value })}
          placeholder="Must exactly match database records"
          required
        />
        <button onClick={validateAndProceed}>Proceed to Enrollment</button>
        {error && <div className="error">{error}</div>}
        {validateResult && (
          <div className="success">
            ✅ Validation successful! Redirecting to enrollment...
          </div>
        )}
      </div>
    </div>
  );
}

