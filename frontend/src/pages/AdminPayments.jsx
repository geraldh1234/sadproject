import { useState, useEffect, useMemo } from "react";

export default function AdminPayments({ api }) {
  const [pending, setPending] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("created_at");
  const [sortOrder, setSortOrder] = useState("desc");
  const [filterPaymentType, setFilterPaymentType] = useState("all");
  const [filterMethod, setFilterMethod] = useState("all");
  const [verificationResult, setVerificationResult] = useState(null);
  const [lastLoadStatus, setLastLoadStatus] = useState("");

  const loadPending = async () => {
    try {
      setLastLoadStatus("Loading...");
      console.log("Loading pending payments with token:", api.adminToken ? "Token present" : "No token");
      const data = await api.request("/api/admin/pending-payments", {
        token: api.adminToken,
      });
      console.log("Pending payments response:", data);
      const payments = data.payments || [];
      setPending(payments);
      setLastLoadStatus(`Loaded ${payments.length} pending payment(s)`);
    } catch (err) {
      console.error("Error loading pending payments:", err);
      setPending([]);
      setLastLoadStatus(`Error: ${err.message || "Failed to load payments"}`);
    }
  };

  // auto-load on mount/token change
  useEffect(() => {
    if (api.adminToken) {
      loadPending();
    }
  }, [api.adminToken]);

  // derived filtered/sorted list
  const visiblePayments = useMemo(() => {
    let list = [...pending];
    const term = searchTerm.trim().toLowerCase();
    if (term) {
      list = list.filter((p) =>
        (p.enrollee_name || "").toLowerCase().includes(term) ||
        (p.email || "").toLowerCase().includes(term) ||
        (p.reference_number || "").toLowerCase().includes(term)
      );
    }
    if (filterPaymentType !== "all") {
      list = list.filter((p) => p.payment_type === filterPaymentType);
    }
    if (filterMethod !== "all") {
      list = list.filter((p) => (p.method || "").toLowerCase() === filterMethod.toLowerCase());
    }

    list.sort((a, b) => {
      let aVal = a[sortBy];
      let bVal = b[sortBy];
      if (sortBy === "amount_paid" || sortBy === "balance") {
        aVal = Number(aVal) || 0;
        bVal = Number(bVal) || 0;
      } else {
        aVal = (aVal || "").toString().toLowerCase();
        bVal = (bVal || "").toString().toLowerCase();
      }
      if (sortOrder === "asc") return aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
      return aVal < bVal ? 1 : aVal > bVal ? -1 : 0;
    });

    return list;
  }, [pending, searchTerm, filterPaymentType, filterMethod, sortBy, sortOrder]);

  const toggleSort = (field) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder("asc");
    }
  };

  const verify = async (id) => {
    try {
      setVerificationResult(null);
      const result = await api.request(`/api/admin/verify-payment/${id}`, {
        method: "POST",
        token: api.adminToken,
      });
      console.log("Verification result:", result);
      setVerificationResult(result);
      await loadPending();
    } catch (err) {
      console.error("Verification error:", err);
      setVerificationResult(null);
    }
  };

  const reject = async (id) => {
    await api.request(`/api/admin/reject-payment/${id}`, {
      method: "POST",
      token: api.adminToken,
    });
    await loadPending();
  };

  return (
    <div className="card">
      <h2>Admin Payments</h2>
      {!api.adminToken && (
        <p style={{ color: "#d32f2f", marginTop: 8 }}>
          ⚠️ Please log in as admin first to load pending payments.
        </p>
      )}

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "12px 0" }}>
        <input
          type="text"
          placeholder="Search enrollee, email, or reference"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ minWidth: 240 }}
        />
        <select value={filterPaymentType} onChange={(e) => setFilterPaymentType(e.target.value)}>
          <option value="all">All payment types</option>
          <option value="downpayment">Downpayment</option>
          <option value="full">Full</option>
        </select>
        <select value={filterMethod} onChange={(e) => setFilterMethod(e.target.value)}>
          <option value="all">All methods</option>
          <option value="gcash">GCash</option>
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
        </select>
        <div style={{ alignSelf: "center", color: "#6b7280" }}>
          {lastLoadStatus || (api.loading ? "Loading..." : "")}
        </div>
      </div>

      {visiblePayments.length === 0 && api.adminToken && !api.loading && (
        <p>No pending payments found.</p>
      )}
      {visiblePayments.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("payment_id")}>ID {sortBy === "payment_id" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("enrollee_name")}>Enrollee {sortBy === "enrollee_name" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("email")}>Email {sortBy === "email" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("amount_paid")}>Amount {sortBy === "amount_paid" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("payment_type")}>Payment Type {sortBy === "payment_type" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("method")}>Method {sortBy === "method" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("reference_number")}>Reference {sortBy === "reference_number" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th>Proof</th>
              <th style={{ cursor: "pointer" }} onClick={() => toggleSort("created_at")}>Created {sortBy === "created_at" ? (sortOrder === "asc" ? "↑" : "↓") : ""}</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visiblePayments.map((p) => (
              <tr key={p.payment_id}>
                <td>{p.payment_id}</td>
                <td>{p.enrollee_name}</td>
                <td>{p.email}</td>
                <td>{p.amount_paid}</td>
                <td>{p.payment_type}</td>
                <td>{p.method}</td>
                <td>{p.reference_number}</td>
                <td>
                  {p.proof_path ? (
                    <a href={`/${p.proof_path}`} target="_blank" rel="noreferrer">
                      View
                    </a>
                  ) : (
                    "-"
                  )}
                </td>
                <td>{p.created_at}</td>
                <td>
                  <button onClick={() => verify(p.payment_id)}>Verify</button>
                  <button onClick={() => reject(p.payment_id)}>Reject</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {verificationResult && (
        <div className="success" style={{ marginTop: 16, padding: 16, backgroundColor: "#e8f5e9", border: "2px solid #4caf50", borderRadius: 8 }}>
          <h3 style={{ marginTop: 0, color: "#2e7d32" }}>✅ Payment Verified Successfully!</h3>
          {verificationResult.student_id && (
            <div style={{ marginTop: 12 }}>
              <strong>Student ID:</strong> <span style={{ fontFamily: "monospace", fontSize: 18, fontWeight: "bold", color: "#1976d2" }}>{verificationResult.student_id}</span>
            </div>
          )}
          {verificationResult.temp_password && (
            <div style={{ marginTop: 8 }}>
              <strong>Temporary Password:</strong> <span style={{ fontFamily: "monospace", fontSize: 18, fontWeight: "bold", color: "#d32f2f" }}>{verificationResult.temp_password}</span>
            </div>
          )}
          {verificationResult.student_id && verificationResult.temp_password && (
            <div style={{ marginTop: 12, fontSize: 14, color: "#666" }}>
              ⚠️ Please save these credentials. The password will be hashed and cannot be retrieved later.
            </div>
          )}
          {verificationResult.cor_path && (
            <div style={{ marginTop: 16 }}>
              <a
                href={`/${verificationResult.cor_path}`}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-block",
                  padding: "10px 20px",
                  backgroundColor: "#1976d2",
                  color: "#fff",
                  textDecoration: "none",
                  borderRadius: 4,
                  fontWeight: "bold",
                }}
              >
                📄 Download COR
              </a>
            </div>
          )}
          <button 
            onClick={() => setVerificationResult(null)} 
            style={{ marginTop: 12, padding: "8px 16px", cursor: "pointer" }}
          >
            Close
          </button>
        </div>
      )}
      {api.error && <div className="error">{api.error}</div>}
      {api.loading && <div className="info">Loading...</div>}
    </div>
  );
}

