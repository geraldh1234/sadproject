import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";

export default function StudentEnrollment({ api }) {
  const navigate = useNavigate();
  const [enrolleeId, setEnrolleeId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [availableSubjects, setAvailableSubjects] = useState([]);
  const [selectPayload, setSelectPayload] = useState({
    enrollee_id: null,
    selected_subject_ids: [],
    completed_subject_ids: [],
  });
  const [reviewSelection, setReviewSelection] = useState([]);
  const [confirmResult, setConfirmResult] = useState(null);
  const [finalConfirmed, setFinalConfirmed] = useState(null);
  const [lockedSelection, setLockedSelection] = useState([]);
  const [yearFilter2, setYearFilter2] = useState("all");
  const [subjectError, setSubjectError] = useState("");
  const [feePayload, setFeePayload] = useState({ enrollee_id: null });
  const [feeResult, setFeeResult] = useState(null);
  const [feeError, setFeeError] = useState("");
  const [paymentPayload, setPaymentPayload] = useState({
    enrollee_id: null,
    payment_type: "downpayment",
    method: "GCash",
    reference_number: "",
    amount_paid: 0,
  });
  const [paymentFile, setPaymentFile] = useState(null);
  const [paymentResult, setPaymentResult] = useState(null);
  const [paymentError, setPaymentError] = useState("");
  const [loading, setLoading] = useState(false);

  // Step-based flow for irregular: 1 = Year Level, 2 = Select Subjects, 3 = Fee Breakdown, 4 = Submit Payment
  // For regular: 1 = Select Subjects, 2 = Fee Breakdown, 3 = Submit Payment
  const [currentStep, setCurrentStep] = useState(1);
  // Dialog state
  const [showPreviewDialog, setShowPreviewDialog] = useState(false);
  // Year level selection for irregular students
  const [selectedYearLevel, setSelectedYearLevel] = useState(1);
  const [yearLevelConfirmed, setYearLevelConfirmed] = useState(false);

  useEffect(() => {
    if (!api.studentToken) {
      navigate("/student-login");
    }
  }, [api.studentToken, navigate]);

  useEffect(() => {
    if (api.studentToken && !preview) {
      startEnrollment();
    }
  }, [api.studentToken]);

  const startEnrollment = async (yearLevel = null) => {
    if (!api.studentToken) return;
    try {
      setLoading(true);
      setSubjectError("");
      const body = yearLevel ? { year_level: yearLevel } : {};
      const data = await api.request("/api/enrollee/start-enrollment-student", {
        method: "POST",
        token: api.studentToken,
        body,
      });

      setPreview(data);
      setEnrolleeId(data.enrollment_preview?.enrollee_id);

      if (data?.enrollment_preview?.subjects) {
        setAvailableSubjects(data.enrollment_preview.subjects);
        const studentType = data.enrollment_preview.student_type;

        const enrolledIds = data.enrollment_preview.subjects
          .filter((s) => s.is_enrolled)
          .map((s) => s.id);
        const creditedIds = data.enrollment_preview.subjects
          .filter((s) => s.is_credited)
          .map((s) => s.id);

        if (studentType === "regular") {
          setSelectPayload((prev) => ({
            ...prev,
            enrollee_id: data.enrollment_preview.enrollee_id,
            selected_subject_ids: data.enrollment_preview.subjects.map((s) => s.id),
            completed_subject_ids: [...creditedIds],
          }));
        } else {
          setSelectPayload((prev) => ({
            ...prev,
            enrollee_id: data.enrollment_preview.enrollee_id,
            selected_subject_ids: [],
            completed_subject_ids: [...enrolledIds, ...creditedIds],
          }));
        }

        setFeePayload({ enrollee_id: data.enrollment_preview.enrollee_id });
        setPaymentPayload((prev) => ({
          ...prev,
          enrollee_id: data.enrollment_preview.enrollee_id,
        }));
      }
    } catch (err) {
      console.error("Failed to start enrollment", err);
      if (err.message && err.message.includes("proceed to the campus")) {
        setSubjectError(err.message);
      } else {
        setSubjectError(err.message || "Failed to start enrollment");
      }
    } finally {
      setLoading(false);
    }
  };

  const groupByYearSem = (list) =>
    list.reduce((acc, s) => {
      const key = `${s.year_level}-${s.semester}`;
      if (!acc[key]) acc[key] = [];
      acc[key].push(s);
      return acc;
    }, {});

  const enrolledSubjectIds = new Set(
    availableSubjects.filter((s) => s.is_enrolled).map((s) => s.id)
  );
  const creditedSubjectIds = new Set(
    availableSubjects.filter((s) => s.is_credited).map((s) => s.id)
  );

  const filteredSubjects2 =
    yearFilter2 === "all"
      ? availableSubjects
      : availableSubjects.filter((s) => String(s.year_level) === yearFilter2);
  const grouped2 = groupByYearSem(filteredSubjects2);

  const openPreviewDialog = () => {
    const selected = availableSubjects.filter((s) =>
      selectPayload.selected_subject_ids.includes(s.id)
    );
    setReviewSelection(selected);
    setShowPreviewDialog(true);
  };

  const selectSubjects = async () => {
    setSubjectError("");
    const toLockIds = reviewSelection.map((s) => s.id);
    const newLocked = Array.from(new Set([...lockedSelection, ...toLockIds]));

    const body = {
      enrollee_id: Number(selectPayload.enrollee_id),
      selected_subject_ids: newLocked,
      completed_subject_ids: selectPayload.completed_subject_ids,
      year_level: selectedYearLevel, // Include selected year level for irregular
    };
    try {
      const res = await api.request("/api/enrollee/select-subjects", {
        method: "POST",
        body,
      });
      setConfirmResult(res);
      setLockedSelection(newLocked);
      setSelectPayload((prev) => ({ ...prev, selected_subject_ids: newLocked }));
      setFinalConfirmed(reviewSelection);
      setShowPreviewDialog(false);
      // Auto-compute fee and go to fee breakdown step
      await computeFeeAndProceed();
    } catch (err) {
      setSubjectError(err.message || "Failed to confirm subjects");
    }
  };

  const computeFeeAndProceed = async () => {
    setFeeError("");
    try {
      const res = await api.request("/api/enrollee/fee-breakdown", {
        method: "POST",
        body: feePayload,
      });
      setFeeResult(res);
      // Move to fee breakdown step
      const studentType = preview?.enrollment_preview?.student_type || "regular";
      if (studentType === "irregular") {
        setCurrentStep(3); // Step 3 for irregular (after year level + subjects)
      } else {
        setCurrentStep(2); // Step 2 for regular
      }
    } catch (err) {
      setFeeError(err.message || "Fee breakdown failed");
    }
  };

  const submitPayment = async () => {
    setPaymentError("");
    if (!paymentFile) {
      setPaymentError("Proof file is required.");
      return;
    }
    const form = new FormData();
    Object.entries(paymentPayload).forEach(([k, v]) => form.append(k, v));
    // Add selected year level for irregular students
    form.append("year_level", selectedYearLevel);
    if (paymentFile) form.append("proof", paymentFile);
    try {
      const res = await api.request("/api/enrollee/submit-payment", {
        method: "POST",
        isForm: true,
        body: form,
      });
      setPaymentResult(res);
    } catch (err) {
      setPaymentError(err.message || "Payment submission failed");
    }
  };

  // For regular students, auto-confirm and proceed
  const confirmRegularSubjects = async () => {
    setSubjectError("");
    const body = {
      enrollee_id: Number(selectPayload.enrollee_id),
      selected_subject_ids: selectPayload.selected_subject_ids,
      completed_subject_ids: selectPayload.completed_subject_ids,
    };
    try {
      const res = await api.request("/api/enrollee/select-subjects", {
        method: "POST",
        body,
      });
      setConfirmResult(res);
      setFinalConfirmed(availableSubjects);
      await computeFeeAndProceed();
    } catch (err) {
      setSubjectError(err.message || "Failed to confirm subjects");
    }
  };

  // Confirm year level for irregular students
  const confirmYearLevel = () => {
    setYearLevelConfirmed(true);
    setCurrentStep(2);
    // Reload subjects based on selected year level
    startEnrollment(selectedYearLevel);
  };

  if (!api.studentToken) {
    return (
      <div className="card">
        <h2>Student Enrollment</h2>
        <div className="error">Please log in to access enrollment.</div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="card">
        <h2>Student Enrollment</h2>
        <div className="info">Loading...</div>
      </div>
    );
  }

  if (!preview) {
    return (
      <div className="card">
        <h2>Student Enrollment</h2>
        {subjectError ? (
          <div className="error" style={{ padding: "20px", fontSize: "16px", textAlign: "center", fontWeight: "bold" }}>
            {subjectError}
          </div>
        ) : (
          <div className="info">Preparing enrollment form...</div>
        )}
      </div>
    );
  }

  const studentType = preview.enrollment_preview?.student_type || "regular";

  // Different step indicators based on student type
  const irregularSteps = [
    "1. Select Year Level",
    "2. Select Subjects",
    "3. Fee & Payment",
  ];
  const regularSteps = [
    "1. Select Subjects",
    "2. Fee & Payment",
  ];
  const steps = studentType === "irregular" ? irregularSteps : regularSteps;

  return (
    <div className="card">
      <h2>Student Enrollment</h2>

      {/* Step Indicator */}
      <div style={{ display: "flex", gap: 16, marginBottom: 24, flexWrap: "wrap" }}>
        {steps.map((step, idx) => (
          <div
            key={idx}
            style={{
              padding: "8px 16px",
              background: currentStep === idx + 1 ? "#4CAF50" : "#ddd",
              color: currentStep === idx + 1 ? "#fff" : "#333",
              borderRadius: 4,
              fontWeight: "bold",
            }}
          >
            {step}
          </div>
        ))}
      </div>

      {/* STEP 1 for IRREGULAR: Select Year Level */}
      {studentType === "irregular" && currentStep === 1 && (
        <div className="section">
          <h3>Select Year Level</h3>
          <div className="info" style={{ marginBottom: 16 }}>
            As an irregular student, please select the year level you want to enroll in.
          </div>
          <div style={{ maxWidth: 300, marginBottom: 16 }}>
            <label>Year Level</label>
            <select
              value={selectedYearLevel}
              onChange={(e) => setSelectedYearLevel(Number(e.target.value))}
              style={{ width: "100%", padding: "8px", fontSize: "16px" }}
            >
              <option value={1}>1st Year</option>
              <option value={2}>2nd Year</option>
              <option value={3}>3rd Year</option>
              <option value={4}>4th Year</option>
            </select>
          </div>
          <button onClick={confirmYearLevel}>
            Confirm Year Level & Proceed
          </button>
        </div>
      )}

      {/* STEP 1 for REGULAR / STEP 2 for IRREGULAR: Select Subjects */}
      {((studentType === "regular" && currentStep === 1) ||
        (studentType === "irregular" && currentStep === 2)) && (
        <div className="section">
          <h3>Select Subjects</h3>
          {studentType === "regular" ? (
            <div>
              <div className="info" style={{ marginBottom: 16 }}>
                Regular students: subjects are auto-selected for your current semester.
              </div>
              <div className="section">
                <h4>Current Semester Subjects</h4>
                <table className="data-table" style={{ width: "100%", marginBottom: 16 }}>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Title</th>
                      <th>Units</th>
                      <th>Year/Sem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {availableSubjects.map((s) => (
                      <tr key={s.id}>
                        <td>{s.code}</td>
                        <td>{s.title}</td>
                        <td>{s.units}</td>
                        <td>{s.year_level}/{s.semester}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button onClick={confirmRegularSubjects} style={{ marginTop: 8 }}>
                  Confirm & Proceed to Fee Breakdown
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="info" style={{ marginBottom: 12 }}>
                Enrolling as Year {selectedYearLevel} student. Select the subjects you want to enroll.
              </div>
              <div className="section">
                <div className="row">
                  <div className="col">
                    <h4>Subjects to Enroll (Irregular)</h4>
                  </div>
                  <div className="col" style={{ maxWidth: 220 }}>
                    <label>Filter by Year</label>
                    <select value={yearFilter2} onChange={(e) => setYearFilter2(e.target.value)}>
                      <option value="all">All</option>
                      <option value="1">1st Year</option>
                      <option value="2">2nd Year</option>
                      <option value="3">3rd Year</option>
                      <option value="4">4th Year</option>
                    </select>
                  </div>
                </div>
                <div className="info" style={{ marginBottom: 12 }}>
                  Previously enrolled/credited subjects are disabled.
                </div>
                {Object.entries(grouped2)
                  .sort()
                  .map(([key, list]) => (
                    <div key={`e-${key}`} className="group-block">
                      <div className="group-title">
                        Year {key.split("-")[0]}, {key.split("-")[1]} semester
                      </div>
                      <div className="subject-grid">
                        {list.map((s) => {
                          const locked = lockedSelection.includes(s.id);
                          const isEnrolled = enrolledSubjectIds.has(s.id);
                          const isCredited = creditedSubjectIds.has(s.id);
                          const isDisabled = locked || isEnrolled || isCredited;
                          const checked =
                            locked ||
                            selectPayload.selected_subject_ids.includes(s.id) ||
                            isEnrolled ||
                            isCredited;
                          return (
                            <label key={`e-${s.id}`} className="checkbox-item">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isDisabled}
                                onChange={(e) => {
                                  setSelectPayload((prev) => {
                                    const next = new Set(prev.selected_subject_ids);
                                    if (e.target.checked) next.add(s.id);
                                    else next.delete(s.id);
                                    return { ...prev, selected_subject_ids: Array.from(next) };
                                  });
                                }}
                              />
                              <span>
                                {s.code} — {s.title} ({s.units}u)
                                {locked ? " [locked]" : ""}
                                {isEnrolled ? " [currently enrolled]" : ""}
                                {isCredited && !isEnrolled ? " [credited]" : ""}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
              </div>
              <button
                onClick={openPreviewDialog}
                disabled={selectPayload.selected_subject_ids.length === 0}
                style={{ marginTop: 16 }}
              >
                Review Selection
              </button>
            </>
          )}
          {subjectError && <div className="error">{subjectError}</div>}
        </div>
      )}

      {/* Fee Breakdown & Submit Payment (Side by Side) */}
      {((studentType === "regular" && currentStep === 2) ||
        (studentType === "irregular" && currentStep === 3)) && (
        <div className="row">
          {/* Left: Fee Breakdown */}
          <div className="col">
            <div className="section" style={{ borderTop: "none", paddingTop: 0, marginTop: 0 }}>
              <h3>Fee Breakdown</h3>
              {feeResult ? (
                <table className="table">
                  <tbody>
                    {Object.entries(feeResult)
                      .filter(([k]) => !["minimum_downpayment", "remaining_balance", "message"].includes(k))
                      .map(([key, value]) => (
                        <tr key={key}>
                          <td style={{ textTransform: "capitalize" }}>
                            {key.replace(/_/g, " ")}
                          </td>
                          <td style={{ textAlign: "right" }}>
                            {typeof value === "number" ? `₱${value.toLocaleString()}` : value}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              ) : (
                <div className="info">Loading fee breakdown...</div>
              )}
              {feeError && <div className="error">{feeError}</div>}
            </div>
          </div>

          {/* Right: Submit Payment */}
          <div className="col">
            <div className="section" style={{ borderTop: "none", paddingTop: 0, marginTop: 0 }}>
              <h3>Submit Payment</h3>
              {paymentResult ? (
                <div className="success">
                  <h4 style={{ marginTop: 0 }}>✅ Payment Submitted!</h4>
                  <p>Your payment is pending verification (24-48 hours).</p>
                </div>
              ) : (
                <>
                  <label>Payment Type</label>
                  <select
                    value={paymentPayload.payment_type}
                    onChange={(e) => setPaymentPayload({ ...paymentPayload, payment_type: e.target.value })}
                    style={{ width: "100%" }}
                  >
                    <option value="downpayment">Downpayment</option>
                    <option value="full">Full Payment</option>
                  </select>
                  {paymentPayload.payment_type === "downpayment" && feeResult?.minimum_downpayment && (
                    <div className="info" style={{ marginBottom: 8 }}>
                      Minimum downpayment: ₱{feeResult.minimum_downpayment.toLocaleString()}
                    </div>
                  )}
                  <label>Method</label>
                  <select
                    value={paymentPayload.method}
                    onChange={(e) => setPaymentPayload({ ...paymentPayload, method: e.target.value })}
                    style={{ width: "100%" }}
                  >
                    <option value="GCash">GCash</option>
                    <option value="PayMaya">PayMaya</option>
                    <option value="Bank">Bank</option>
                    <option value="Cash">Cash</option>
                  </select>
                  <label>Reference Number</label>
                  <input
                    value={paymentPayload.reference_number}
                    onChange={(e) => setPaymentPayload({ ...paymentPayload, reference_number: e.target.value })}
                    placeholder="Enter reference number"
                    style={{ width: "100%" }}
                  />
                  <label>Amount Paid</label>
                  <input
                    type="number"
                    value={paymentPayload.amount_paid}
                    onChange={(e) => setPaymentPayload({ ...paymentPayload, amount_paid: e.target.value })}
                    placeholder="Enter amount"
                    style={{ width: "100%" }}
                  />
                  <label>Proof of Payment (file)</label>
                  <input type="file" onChange={(e) => setPaymentFile(e.target.files[0])} />
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <button onClick={() => setCurrentStep(1)} style={{ background: "#6b7280" }}>Back</button>
                    <button onClick={submitPayment}>
                      Submit Payment
                    </button>
                  </div>
                  {paymentError && <div className="error">{paymentError}</div>}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Preview Dialog */}
      {showPreviewDialog && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
          }}
          onClick={() => setShowPreviewDialog(false)}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 8,
              padding: 24,
              maxWidth: 500,
              width: "90%",
              maxHeight: "80vh",
              overflow: "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ marginTop: 0 }}>Selection Preview</h3>
            {reviewSelection.length === 0 ? (
              <div className="info">No subjects selected.</div>
            ) : (
              <>
                <table className="data-table" style={{ width: "100%", marginBottom: 16 }}>
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Title</th>
                      <th>Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviewSelection.map((s) => (
                      <tr key={s.id}>
                        <td>{s.code}</td>
                        <td>{s.title}</td>
                        <td>{s.units}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ fontWeight: "bold", marginBottom: 16 }}>
                  Total Units: {reviewSelection.reduce((sum, s) => sum + (s.units || 0), 0)}
                </div>
              </>
            )}
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button onClick={() => setShowPreviewDialog(false)} style={{ background: "#999" }}>
                Cancel
              </button>
              <button onClick={selectSubjects} disabled={reviewSelection.length === 0}>
                Confirm Subjects
              </button>
            </div>
            {subjectError && <div className="error" style={{ marginTop: 12 }}>{subjectError}</div>}
          </div>
        </div>
      )}

      {api.error && <div className="error">{api.error}</div>}
      {api.loading && <div className="info">Loading...</div>}
    </div>
  );
}
