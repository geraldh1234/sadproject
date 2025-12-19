import { useState, useEffect } from "react";

export default function EnrolleeFlow({ api }) {
  const [currentStep, setCurrentStep] = useState(1); // 1: Start, 2: Select Subjects, 3: Fee & Payment
  const [startPayload, setStartPayload] = useState({
    enrollee_id: api.enrolleeData?.id || 1,
    course_code: "BSIT",
    student_type: "regular",
    year_level: "1",
    semester: "1st",
  });
  const [preview, setPreview] = useState(null);
  const [selectPayload, setSelectPayload] = useState({
    enrollee_id: api.enrolleeData?.id || 1,
    selected_subject_ids: [],
    completed_subject_ids: [],
  });
  const [feePayload, setFeePayload] = useState({
    enrollee_id: api.enrolleeData?.id || 1,
  });
  const [availableSubjects, setAvailableSubjects] = useState([]);

  const [paymentPayload, setPaymentPayload] = useState({
    enrollee_id: api.enrolleeData?.id || 1,
    payment_type: "downpayment",
    method: "GCash",
    reference_number: "",
    amount_paid: "",
  });

  useEffect(() => {
    if (api.enrolleeData?.id) {
      const id = api.enrolleeData.id;
      setStartPayload((prev) => ({ ...prev, enrollee_id: id }));
      setSelectPayload((prev) => ({ ...prev, enrollee_id: id }));
      setFeePayload({ enrollee_id: id });
      setPaymentPayload((prev) => ({ ...prev, enrollee_id: id }));
    }
  }, [api.enrolleeData]);
  const [paymentFile, setPaymentFile] = useState(null);
  const [feeResult, setFeeResult] = useState(null);
  const [paymentResult, setPaymentResult] = useState(null);
  const [paymentError, setPaymentError] = useState("");
  const [reviewSelection, setReviewSelection] = useState([]);
  const [confirmResult, setConfirmResult] = useState(null);
  const [finalConfirmed, setFinalConfirmed] = useState(null);
  const [lockedSelection, setLockedSelection] = useState([]);
  const [yearFilter1, setYearFilter1] = useState("all");
  const [yearFilter2, setYearFilter2] = useState("all");
  const [reviewCredit, setReviewCredit] = useState([]);
  const [creditConfirmed, setCreditConfirmed] = useState([]);
  const [subjectError, setSubjectError] = useState("");
  const [feeError, setFeeError] = useState("");

  const startEnrollment = async () => {
    const res = await api.request("/api/enrollee/start-enrollment", {
      method: "POST",
      body: {
        enrollee_id: startPayload.enrollee_id,
        course_code: startPayload.course_code,
        student_type: startPayload.student_type,
        year_level: startPayload.year_level,
        semester: startPayload.semester,
      },
    });
    setPreview(res);
    if (res?.enrollment_preview?.subjects) {
      let subjects = res.enrollment_preview.subjects;
      
      if (startPayload.student_type === "regular") {
        subjects = subjects.filter(
          s => String(s.year_level) === String(startPayload.year_level) && 
               s.semester === startPayload.semester
        );
      }
      
      setAvailableSubjects(subjects);
      if (startPayload.student_type === "regular") {
        setSelectPayload((prev) => ({
          ...prev,
          selected_subject_ids: subjects.map((s) => s.id),
        }));
      } else {
        setSelectPayload((prev) => ({ ...prev, selected_subject_ids: [] }));
      }
      // Move to step 2 after starting enrollment
      setCurrentStep(2);
    }
  };

  const selectSubjects = async () => {
    setSubjectError("");
    const toLockIds = reviewSelection.map((s) => s.id);
    const newLocked = Array.from(new Set([...lockedSelection, ...toLockIds]));

    const body = {
      enrollee_id: Number(selectPayload.enrollee_id),
      selected_subject_ids: newLocked,
      completed_subject_ids: selectPayload.completed_subject_ids,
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
      // Auto-load fee breakdown and move to step 3
      await feeBreakdown();
      setCurrentStep(3);
    } catch (err) {
      setSubjectError(err.message || "Failed to confirm subjects");
    }
  };

  const groupByYearSem = (list) =>
    list.reduce((acc, s) => {
      const key = `${s.year_level}-${s.semester}`;
      if (!acc[key]) acc[key] = [];
      acc[key].push(s);
      return acc;
    }, {});

  const creditedIds = new Set(
    (creditConfirmed.length > 0
      ? creditConfirmed
      : availableSubjects.filter((s) => selectPayload.completed_subject_ids.includes(s.id))
    ).map((s) => s.id)
  );

  const filteredSubjects1 =
    yearFilter1 === "all"
      ? availableSubjects
      : availableSubjects.filter((s) => String(s.year_level) === yearFilter1);
  const grouped1 = groupByYearSem(filteredSubjects1);

  const filteredSubjects2 =
    yearFilter2 === "all"
      ? availableSubjects
      : availableSubjects.filter((s) => String(s.year_level) === yearFilter2);
  const grouped2 = groupByYearSem(filteredSubjects2);

  const feeBreakdown = async () => {
    setFeeError("");
    try {
      const res = await api.request("/api/enrollee/fee-breakdown", {
        method: "POST",
        body: feePayload,
      });
      setFeeResult(res);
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
    
    // Validate amount based on payment type
    const amountPaid = parseFloat(paymentPayload.amount_paid) || 0;
    const totalAssessment = feeResult?.total_assessment || 0;
    const minDownpayment = feeResult?.minimum_downpayment || 0;
    
    if (paymentPayload.payment_type === "full") {
      if (amountPaid < totalAssessment) {
        setPaymentError(`Full payment requires at least ₱${totalAssessment.toLocaleString()}. You entered ₱${amountPaid.toLocaleString()}.`);
        return;
      }
    } else {
      // downpayment
      if (amountPaid < minDownpayment) {
        setPaymentError(`Downpayment requires at least ₱${minDownpayment.toLocaleString()}. You entered ₱${amountPaid.toLocaleString()}.`);
        return;
      }
    }
    
    const form = new FormData();
    Object.entries(paymentPayload).forEach(([k, v]) => form.append(k, v));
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

  // For regular students, confirm subjects and go to fee/payment
  const confirmRegularSubjects = async () => {
    setSubjectError("");
    const body = {
      enrollee_id: Number(selectPayload.enrollee_id),
      selected_subject_ids: selectPayload.selected_subject_ids,
      completed_subject_ids: selectPayload.completed_subject_ids, // Preserve credited subjects
    };
    try {
      const res = await api.request("/api/enrollee/select-subjects", {
        method: "POST",
        body,
      });
      setConfirmResult(res);
      setFinalConfirmed(availableSubjects);
      await feeBreakdown();
      setCurrentStep(3);
    } catch (err) {
      setSubjectError(err.message || "Failed to confirm subjects");
    }
  };

  if (!api.enrolleeData) {
    return (
      <div className="card">
        <h2>Enrollment Flow</h2>
        <div className="error">
          Please validate your enrollment code first from the{" "}
          <a href="/new-enrollee">New Enrollee Dashboard</a>.
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Enrollment Flow</h2>
      <div className="info" style={{ marginBottom: 16 }}>
        Enrollee: {api.enrolleeData.name} (ID: {api.enrolleeData.id})
      </div>

      {/* Step Indicator */}
      <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
        <div className={currentStep === 1 ? "pill" : ""} style={{ 
          padding: "8px 16px", 
          background: currentStep === 1 ? "var(--green)" : "#e5e7eb", 
          color: currentStep === 1 ? "white" : "#666",
          borderRadius: 6,
          fontWeight: currentStep === 1 ? "bold" : "normal",
          border: currentStep === 1 ? "1px solid var(--green)" : "1px solid var(--border)"
        }}>
          1. Start Enrollment
        </div>
        <div className={currentStep === 2 ? "pill" : ""} style={{ 
          padding: "8px 16px", 
          background: currentStep === 2 ? "var(--green)" : "#e5e7eb", 
          color: currentStep === 2 ? "white" : "#666",
          borderRadius: 6,
          fontWeight: currentStep === 2 ? "bold" : "normal",
          border: currentStep === 2 ? "1px solid var(--green)" : "1px solid var(--border)"
        }}>
          2. Select Subjects
        </div>
        <div className={currentStep === 3 ? "pill" : ""} style={{ 
          padding: "8px 16px", 
          background: currentStep === 3 ? "var(--green)" : "#e5e7eb", 
          color: currentStep === 3 ? "white" : "#666",
          borderRadius: 6,
          fontWeight: currentStep === 3 ? "bold" : "normal",
          border: currentStep === 3 ? "1px solid var(--green)" : "1px solid var(--border)"
        }}>
          3. Fee & Payment
        </div>
      </div>

      {/* Step 1: Start Enrollment */}
      {currentStep === 1 && (
        <div className="section">
          <h3>Start Enrollment</h3>
          <div className="info">Enrollee ID: {startPayload.enrollee_id}</div>
          <label>Course</label>
          <select
            value={startPayload.course_code}
            onChange={(e) => setStartPayload({ ...startPayload, course_code: e.target.value })}
          >
            <option value="BSIT">BSIT (Available)</option>
            <option value="CCS" disabled>CCS (Unavailable)</option>
            <option value="BSOA" disabled>BSOA (Unavailable)</option>
            <option value="COA" disabled>COA (Unavailable)</option>
          </select>
          <label>Student Type</label>
          <select
            value={startPayload.student_type}
            onChange={(e) => setStartPayload({ ...startPayload, student_type: e.target.value })}
          >
            <option value="regular">Regular (Follows standard curriculum)</option>
            <option value="irregular">Irregular (Can take subjects from different year levels)</option>
          </select>
          <p className="info" style={{ fontSize: 12, marginTop: 4, color: "#666" }}>
            Regular: First-time students follow standard sequence (1st year → 2nd year → etc.)<br/>
            Irregular: For students who need to take subjects out of sequence (e.g., transferees with credits)
          </p>
          <label>Year Level to Enroll</label>
          <select
            value={startPayload.year_level}
            onChange={(e) => setStartPayload({ ...startPayload, year_level: e.target.value })}
          >
            <option value="1">1st Year</option>
            <option value="2">2nd Year</option>
            <option value="3">3rd Year</option>
            <option value="4">4th Year</option>
          </select>
          {startPayload.student_type === "regular" && (
            <>
              <label>Semester</label>
              <select
                value={startPayload.semester}
                onChange={(e) => setStartPayload({ ...startPayload, semester: e.target.value })}
              >
                <option value="1st">1st Semester</option>
                <option value="2nd">2nd Semester</option>
              </select>
            </>
          )}
          <button onClick={startEnrollment}>Start Enrollment</button>
        </div>
      )}

      {/* Step 2: Select Subjects */}
      {currentStep === 2 && (
        <div className="section">
          <h3>Select Subjects</h3>
          {startPayload.student_type === "regular" ? (
            <div>
              <h4>Subjects for Year {startPayload.year_level}, {startPayload.semester} Semester</h4>
              <table className="table" style={{ marginBottom: 16 }}>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Title</th>
                    <th style={{ textAlign: "center" }}>Units</th>
                  </tr>
                </thead>
                <tbody>
                  {availableSubjects.map((s) => (
                    <tr key={s.id}>
                      <td>{s.code}</td>
                      <td>{s.title}</td>
                      <td style={{ textAlign: "center" }}>{s.units}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={{ fontWeight: "bold" }}>
                    <td colSpan={2}>Total Units</td>
                    <td style={{ textAlign: "center" }}>
                      {availableSubjects.reduce((sum, s) => sum + (s.units || 0), 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => setCurrentStep(1)} style={{ background: "#6b7280" }}>Back</button>
                <button onClick={confirmRegularSubjects}>
                  Confirm & Proceed to Payment
                </button>
              </div>
              {subjectError && <div className="error">{subjectError}</div>}
            </div>
          ) : (
            <>
              <div className="section">
                <div className="row">
                  <div className="col">
                    <h4>Select Credited Subjects (prereq credit)</h4>
                  </div>
                  <div className="col" style={{ maxWidth: 220 }}>
                    <label>Filter by Year</label>
                    <select value={yearFilter1} onChange={(e) => setYearFilter1(e.target.value)}>
                      <option value="all">All</option>
                      <option value="1">1st Year</option>
                      <option value="2">2nd Year</option>
                      <option value="3">3rd Year</option>
                      <option value="4">4th Year</option>
                    </select>
                  </div>
                </div>
                {Object.keys(grouped1).length === 0 && <div className="info">No subjects loaded yet.</div>}
                {Object.entries(grouped1)
                  .sort()
                  .map(([key, list]) => {
                    const [year, sem] = key.split("-");
                    return (
                      <div key={`credit-${key}`} className="group-block">
                        <div className="group-title">
                          Year {year}, {sem} semester
                        </div>
                        <div className="subject-grid">
                          {list.map((s) => {
                            const checked = selectPayload.completed_subject_ids.includes(s.id);
                            return (
                              <label key={`c-${s.id}`} className="checkbox-item">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setSelectPayload((prev) => {
                                      const next = new Set(prev.completed_subject_ids);
                                      if (e.target.checked) next.add(s.id);
                                      else next.delete(s.id);
                                      return { ...prev, completed_subject_ids: Array.from(next) };
                                    });
                                  }}
                                />
                                <span>{s.code} — {s.title}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                <button
                  onClick={() =>
                    setReviewCredit(
                      availableSubjects.filter((s) => selectPayload.completed_subject_ids.includes(s.id))
                    )
                  }
                >
                  Review Credited Selection
                </button>
                {reviewCredit.length > 0 && (
                  <div className="section">
                    <h4>Credited Selection Preview</h4>
                    <ul>
                      {reviewCredit.map((s) => (
                        <li key={`rc-${s.id}`}>
                          {s.code} — {s.title} ({s.units}u)
                        </li>
                      ))}
                    </ul>
                    <button onClick={() => setCreditConfirmed(reviewCredit)}>
                      Confirm Credited Subjects
                    </button>
                    {creditConfirmed.length > 0 && (
                      <div className="info">
                        {creditConfirmed.length} credited subject(s) confirmed.
                      </div>
                    )}
                  </div>
                )}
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
                {lockedSelection.length === 0 && (
                  <div className="info">Review and confirm selection above to lock subjects.</div>
                )}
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
                          const credited = creditedIds.has(s.id);
                          const checked =
                            locked ||
                            selectPayload.selected_subject_ids.includes(s.id) ||
                            credited;
                          return (
                            <label key={`e-${s.id}`} className="checkbox-item">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={locked || credited}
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
                                {credited ? " [credited]" : ""}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
              </div>
              <button
                onClick={() => {
                  setReviewSelection(
                    availableSubjects.filter((s) =>
                      selectPayload.selected_subject_ids.includes(s.id)
                    )
                  );
                  setConfirmResult(null);
                  setFinalConfirmed(null);
                }}
              >
                Review Selection
              </button>
              {reviewSelection.length > 0 && (
                <div className="section">
                  <h4>Selection Preview</h4>
                  <ul>
                    {reviewSelection.map((s) => (
                      <li key={`r-${s.id}`}>
                        {s.code} — {s.title} ({s.units}u)
                      </li>
                    ))}
                  </ul>
                  <button onClick={selectSubjects}>
                    Confirm & Proceed to Payment
                  </button>
                </div>
              )}
              {subjectError && <div className="error">{subjectError}</div>}
              <div style={{ marginTop: 16 }}>
                <button onClick={() => setCurrentStep(1)} style={{ background: "#6b7280" }}>Back</button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Step 3: Fee Breakdown & Submit Payment (Side by Side) */}
      {currentStep === 3 && (
        <div className="row">
          {/* Left: Fee Breakdown */}
          <div className="col">
            <div className="section" style={{ borderTop: "none", paddingTop: 0, marginTop: 0 }}>
              <h3>Fee Breakdown</h3>
              {feeResult ? (
                <table className="table">
                  <tbody>
                    {Object.entries(feeResult)
                      .filter(([k]) => k !== "minimum_downpayment" && k !== "remaining_balance" && k !== "message")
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
                  />
                  <label>Amount Paid</label>
                  <input
                    type="number"
                    value={paymentPayload.amount_paid}
                    onChange={(e) => setPaymentPayload({ ...paymentPayload, amount_paid: e.target.value })}
                    placeholder="Enter amount"
                  />
                  <label>Proof of Payment (file)</label>
                  <input type="file" onChange={(e) => setPaymentFile(e.target.files[0])} />
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <button onClick={() => setCurrentStep(2)} style={{ background: "#6b7280" }}>Back</button>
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

      {api.error && <div className="error">{api.error}</div>}
      {api.loading && <div className="info">Loading...</div>}
    </div>
  );
}
