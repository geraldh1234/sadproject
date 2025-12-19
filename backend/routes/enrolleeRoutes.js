const express = require("express");
const db = require("../config/db");
const { authenticate, requireRoles } = require("../middleware/auth");
const logActivity = require("../utils/activityLogger");

const router = express.Router();
const MAX_UNITS = parseInt(process.env.MAX_UNITS || "29", 10);

let hasTxnColChecked = false;
let hasTransactionNumberColumn = false;

function ensureTransactionNumberColumn(cb) {
  if (hasTxnColChecked) return cb(hasTransactionNumberColumn);
  db.query("SHOW COLUMNS FROM payments LIKE 'transaction_number'", (err, rows) => {
    hasTxnColChecked = true;
    if (err) {
      console.error("Column check error (transaction_number):", err);
      return cb(false);
    }
    hasTransactionNumberColumn = rows && rows.length > 0;
    return cb(hasTransactionNumberColumn);
  });
}

// ===================================================
// VALIDATE ENROLLMENT CODE (FIRST-TIME ENROLLEE)
// POST /api/enrollee/validate-code
// ===================================================
router.post("/validate-code", (req, res) => {
  const { enrollment_code, full_name } = req.body;

  if (!enrollment_code || !full_name) {
    return res.status(400).json({
      message: "Enrollment code and full name are required",
    });
  }

  const sql = `
    SELECT * FROM enrollees
    WHERE enrollment_code = ?
    LIMIT 1
  `;

  db.query(sql, [enrollment_code], (err, results) => {
    if (err) {
      console.error("Enrollment code lookup error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (results.length === 0) {
      return res.status(404).json({ message: "Invalid enrollment code" });
    }

    const enrollee = results[0];

    // ✅ FULL NAME MATCH CHECK (case-insensitive) - REQUIRED
    if (enrollee.full_name.toLowerCase() !== full_name.toLowerCase()) {
      return res.status(400).json({ message: "Full name does not match" });
    }

    // ✅ EXPIRATION CHECK
    if (enrollee.expires_at && new Date(enrollee.expires_at) < new Date()) {
      return res.status(410).json({ message: "Enrollment code has expired" });
    }

    // ✅ ONE-TIME USE CHECK
    // Only block if status is 'converted' (student already created)
    // Allow reuse if status is 'pending', 'rejected', or 'payment_submitted' (can retry)
    if (enrollee.status === "converted") {
      return res.status(409).json({ message: "Enrollment code already used and student account created" });
    }

    // Check if there's a verified payment (student already created via payment verification)
    // If payment was rejected or deleted, allow reuse
    const checkPaymentSql = `
      SELECT p.id, p.status 
      FROM payments p 
      WHERE p.enrollee_id = ? AND p.status = 'verified'
      LIMIT 1
    `;
    db.query(checkPaymentSql, [enrollee.id], (errPay, payResults) => {
      if (errPay) {
        console.error("Payment check error:", errPay);
        // Continue anyway - non-fatal
      }

      if (payResults && payResults.length > 0) {
        return res.status(409).json({ 
          message: "Enrollment code already used. Student account already created." 
        });
      }

      // ✅ SUCCESS - Allow enrollment to proceed
      return res.json({
        valid: true,
        enrollee: {
          id: enrollee.id,
          full_name: enrollee.full_name,
          email: enrollee.email,
          course_applied: enrollee.course_applied,
          applicant_type: enrollee.applicant_type,
          student_type_choice: enrollee.student_type_choice,
          expires_at: enrollee.expires_at,
          status: enrollee.status,
        },
        message: "✅ Enrollment code is valid. You may proceed.",
      });
    });
  });
});
// ===================================================
// GET active courses
// GET /api/courses/active
// ===================================================
router.get("/courses/active", (req, res) => {
  const sql = `SELECT id, code, name FROM courses WHERE is_active = 1 ORDER BY name`;
  db.query(sql, (err, results) => {
    if (err) {
      console.error("Error fetching active courses:", err);
      return res.status(500).json({ message: "Server error" });
    }
    return res.json({ courses: results });
  });
});

// ===================================================
// START ENROLLMENT (provisional)
// POST /api/enrollee/start-enrollment
//
// Body:
// {
//   "enrollee_id": 1,
//   "course_id": 1,          // optional if course_code provided
//   "course_code": "BSIT",   // optional if course_id provided
//   "student_type": "regular" // or "irregular"
// }
// ===================================================
router.post("/start-enrollment", (req, res) => {
  const { enrollee_id, course_id, course_code, student_type, semester, year_level } = req.body;
  console.log("📋 start-enrollment request:", { enrollee_id, course_code, student_type, semester, year_level });

  if (!enrollee_id || (!course_id && !course_code) || !student_type) {
    return res.status(400).json({
      message: "enrollee_id, course_id/course_code and student_type are required",
    });
  }
  
  // Default semester to 1st if not provided
  const selectedSemester = semester || "1st";

  // 1) Load enrollee
  const sqlEnrollee = `SELECT * FROM enrollees WHERE id = ? LIMIT 1`;
  db.query(sqlEnrollee, [enrollee_id], (err, enrolleeRes) => {
    if (err) {
      console.error("Enrollee lookup error:", err);
      return res.status(500).json({ message: "Server error" });
    }
    if (enrolleeRes.length === 0) {
      return res.status(404).json({ message: "Enrollee not found" });
    }
    const enrollee = enrolleeRes[0];

    // check code usage / expiry
    if (enrollee.expires_at && new Date(enrollee.expires_at) < new Date()) {
      return res.status(410).json({ message: "Enrollment code has expired" });
    }
    if (enrollee.used_at || enrollee.status === "converted") {
      return res.status(409).json({ message: "Enrollment code already used" });
    }

    // 2) Resolve course id if given as code
    const resolveCourse = (cb) => {
      if (course_id) return cb(null, course_id);

      const sqlCourse = `SELECT id FROM courses WHERE code = ? AND is_active = 1 LIMIT 1`;
      db.query(sqlCourse, [course_code], (err2, courseRes) => {
        if (err2) return cb(err2);
        if (courseRes.length === 0) return cb(new Error("Course not found or not active"));
        return cb(null, courseRes[0].id);
      });
    };

    resolveCourse((courseErr, resolvedCourseId) => {
      if (courseErr) {
        if (courseErr.message === "Course not found or not active") {
          return res.status(400).json({ message: "Course not found or is inactive" });
        }
        console.error("Course resolve error:", courseErr);
        return res.status(500).json({ message: "Server error" });
      }

      // 3) Update enrollee record with chosen course, student type, and year level
      const updSql = `UPDATE enrollees SET course_applied = ?, student_type_choice = ?, selected_year_level = ?, updated_at = NOW() WHERE id = ?`;
      // we will store the course code (fetch code now)
      db.query(`SELECT code, name FROM courses WHERE id = ? LIMIT 1`, [resolvedCourseId], (errC, courseData) => {
        if (errC) {
          console.error("Course fetch error:", errC);
          return res.status(500).json({ message: "Server error" });
        }
        if (courseData.length === 0) {
          return res.status(400).json({ message: "Course not found" });
        }
        const courseCodeToStore = courseData[0].code;
        const courseName = courseData[0].name;

        db.query(updSql, [courseCodeToStore, student_type, year_level, enrollee_id], (errU) => {
          if (errU) {
            console.error("Failed to update enrollee:", errU);
            // continue; not fatal for read-only preview, but inform client
            return res.status(500).json({ message: "Server error while saving selection" });
          }

          // 4) get current active academic period
          const sqlAP = `SELECT id, academic_year, semester FROM academic_periods WHERE is_active = 1 LIMIT 1`;
          db.query(sqlAP, (errAP, apRes) => {
            if (errAP) {
              console.error("Academic period lookup error:", errAP);
              return res.status(500).json({ message: "Server error" });
            }
            if (apRes.length === 0) {
              return res.status(500).json({ message: "No active academic period configured" });
            }
            const activeAP = apRes[0];

            // 5) Load subjects depending on student_type
            // Get year_level from request body (default to 1)
            const yearLevel = req.body.year_level || 1;
            
            let sqlSubjects;
            let params = [resolvedCourseId];
            if (student_type === "regular") {
              // For regular students, return subjects for selected year and semester
              sqlSubjects = `
                SELECT id, code, title, units, year_level, semester, is_active
                FROM subjects
                WHERE course_id = ? AND year_level = ? AND semester = ? AND is_active = 1
                ORDER BY year_level, semester, id
              `;
              params = [resolvedCourseId, yearLevel, selectedSemester];
            } else {
              // irregular: return all active subjects for the course
              sqlSubjects = `
                SELECT id, code, title, units, year_level, semester, is_active
                FROM subjects
                WHERE course_id = ? AND is_active = 1
                ORDER BY year_level, semester, id
              `;
            }

            db.query(sqlSubjects, params, (errS, subs) => {
              if (errS) {
                console.error("Subjects lookup error:", errS);
                return res.status(500).json({ message: "Server error" });
              }

              // 6) Prepare response mapping
              const unitLimit = MAX_UNITS;
              const subjectList = subs.map((s) => ({
                id: s.id,
                code: s.code,
                title: s.title,
                units: s.units,
                year_level: s.year_level,
                semester: s.semester,
                selectable: student_type === "irregular", // regular: not selectable by applicant
              }));

              // 7) Return enrollment preview (no enrollments table write for now)
              logActivity(null, "enrollment_preview", "enrollee", enrollee.id, `course:${courseCodeToStore};type:${student_type}`);
              return res.json({
                enrollment_preview: {
                  enrollee_id: enrollee.id,
                  enrollee_name: enrollee.full_name,
                  course: {
                    id: resolvedCourseId,
                    code: courseCodeToStore,
                    name: courseName,
                  },
                  student_type,
                  academic_period: {
                    id: activeAP.id,
                    academic_year: activeAP.academic_year,
                    semester: activeAP.semester,
                  },
                  unit_limit: unitLimit,
                  subjects: subjectList,
                },
                message: "✅ Enrollment preview ready. For irregular students, proceed to select subjects.",
              });
            }); // end subjects query
          }); // end academic period query
        }); // end update enrollee
      }); // end course fetch
    }); // end resolveCourse
  }); // end enrollee query
});
router.post("/select-subjects", (req, res) => {
  const { enrollee_id, selected_subject_ids, completed_subject_ids = [], year_level } = req.body;
  if (!enrollee_id || !Array.isArray(selected_subject_ids)) {
    return res.status(400).json({ message: "Invalid payload" });
  }

  // Handle empty subject selection
  if (selected_subject_ids.length === 0) {
    return res.status(400).json({ message: "Please select at least one subject" });
  }

  // First get the enrollee to check student type
  db.query(`SELECT student_type_choice FROM enrollees WHERE id = ?`, [enrollee_id], (errE, enrolleeRows) => {
    if (errE) {
      console.error("select-subjects enrollee lookup error:", errE);
      return res.status(500).json({ message: "Server error" });
    }
    const studentType = enrolleeRows[0]?.student_type_choice || "regular";

    const sql = `SELECT * FROM subjects WHERE id IN (?)`;
    db.query(sql, [selected_subject_ids], (err, subjects) => {
      if (err) {
        console.error("select-subjects query error:", err);
        return res.status(500).json({ message: "Server error" });
      }

      let totalUnits = subjects.reduce((sum, s) => sum + s.units, 0);
      const MAX_UNITS_LOCAL = MAX_UNITS;

      if (totalUnits > MAX_UNITS_LOCAL) {
        return res.status(400).json({
          message: `Unit overload detected: ${totalUnits}/${MAX_UNITS_LOCAL}`,
        });
      }

      // PREREQUISITE CHECK - Only for irregular students
      if (studentType === "irregular") {
        const prereqSql = `
          SELECT subject_id, prerequisite_subject_id
          FROM subject_prerequisites
          WHERE subject_id IN (?)
        `;

        db.query(prereqSql, [selected_subject_ids], (err2, prereqs) => {
          if (err2) return res.status(500).json({ message: "Server error" });

          const taken = new Set(selected_subject_ids);
          const completed = new Set(completed_subject_ids || []);

          for (let p of prereqs) {
            if (!taken.has(p.prerequisite_subject_id) && !completed.has(p.prerequisite_subject_id)) {
              return res.status(400).json({
                message: "Missing prerequisite detected.",
                subject_id: p.subject_id,
                required_subject_id: p.prerequisite_subject_id,
              });
            }
          }

          proceedWithScheduleCheck();
        });
      } else {
        // Regular students skip prerequisite check
        proceedWithScheduleCheck();
      }

      function proceedWithScheduleCheck() {
        // Schedule conflict check disabled - class_schedules table removed
        // Update enrollee with selected subjects, completed subjects (credited), and year level (for irregular students)
        // Store completed_subject_ids for irregular students so they can be retrieved later
        // First check if completed_subject_ids column exists, if not, update without it
        db.query("SHOW COLUMNS FROM enrollees LIKE 'completed_subject_ids'", (colErr, colRows) => {
          const hasCompletedCol = colRows && colRows.length > 0;
          
          let updSql;
          let updParams;
          
          if (hasCompletedCol) {
            // Column exists, include it in update
            updSql = year_level 
              ? `UPDATE enrollees SET selected_subjects = ?, completed_subject_ids = ?, total_units_selected = ?, selected_year_level = ? WHERE id = ?`
              : `UPDATE enrollees SET selected_subjects = ?, completed_subject_ids = ?, total_units_selected = ? WHERE id = ?`;
            updParams = year_level 
              ? [JSON.stringify(selected_subject_ids), JSON.stringify(completed_subject_ids), totalUnits, year_level, enrollee_id]
              : [JSON.stringify(selected_subject_ids), JSON.stringify(completed_subject_ids), totalUnits, enrollee_id];
          } else {
            // Column doesn't exist yet, update without it (fallback)
            console.warn("⚠️ completed_subject_ids column not found. Run migration: backend/add_completed_subjects_column.sql");
            updSql = year_level 
              ? `UPDATE enrollees SET selected_subjects = ?, total_units_selected = ?, selected_year_level = ? WHERE id = ?`
              : `UPDATE enrollees SET selected_subjects = ?, total_units_selected = ? WHERE id = ?`;
            updParams = year_level 
              ? [JSON.stringify(selected_subject_ids), totalUnits, year_level, enrollee_id]
              : [JSON.stringify(selected_subject_ids), totalUnits, enrollee_id];
          }

          db.query(updSql, updParams, (updErr) => {
            if (updErr) {
              console.error("select-subjects update error:", updErr);
              return res.status(500).json({ message: "Server error" });
            }
            return res.json({
              message: "✅ Subjects confirmed. Ready for payment.",
              total_units: totalUnits,
              subjects,
            });
          });
        });
      } // end proceedWithScheduleCheck function
    }); // end subjects query
  }); // end enrollee query
}); // end route select-subjects
// ===================================================
// FEE BREAKDOWN ENGINE (PHASE 2.4)
// POST /api/enrollee/fee-breakdown
// ===================================================
router.post("/fee-breakdown", (req, res) => {
  const { enrollee_id } = req.body;

  if (!enrollee_id) {
    return res.status(400).json({ message: "enrollee_id is required" });
  }

  // TEMPORARY DEVELOPMENT FEES
  const TUITION_PER_UNIT = 450;
  const MISC_FEE = 1500;
  const NSTP_FEE = 250;
  const OJT_FEE = 3000;
  const DOWNPAYMENT_RATE = 0.30;

  // 1) Get selected units
  const sqlEnrollee = `
    SELECT selected_subjects, total_units_selected
    FROM enrollees
    WHERE id = ?
    LIMIT 1
  `;

  db.query(sqlEnrollee, [enrollee_id], (err, enrolleeRes) => {
    if (err) {
      console.error("Fee breakdown enrollee lookup error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (enrolleeRes.length === 0) {
      return res.status(404).json({ message: "Enrollee not found" });
    }

    const enrollee = enrolleeRes[0];

    if (!enrollee.total_units_selected || !enrollee.selected_subjects) {
      return res.status(400).json({
        message: "No confirmed subjects found. Select subjects first.",
      });
    }

    const subjectIds = JSON.parse(enrollee.selected_subjects);

    // 2) Load subjects to detect NSTP / OJT
    const sqlSubjects = `SELECT id, code FROM subjects WHERE id IN (?)`;

    db.query(sqlSubjects, [subjectIds], (err2, subjects) => {
      if (err2) {
        console.error("Fee breakdown subject lookup error:", err2);
        return res.status(500).json({ message: "Server error" });
      }

      let hasNSTP = false;
      let hasOJT = false;

      subjects.forEach((s) => {
        if (s.code.startsWith("NSTP")) hasNSTP = true;
        if (s.code === "OJT") hasOJT = true;
      });

      // 3) Compute fees
      const totalUnits = enrollee.total_units_selected;
      const tuitionTotal = totalUnits * TUITION_PER_UNIT;

      const nstpFeeApplied = hasNSTP ? NSTP_FEE : 0;
      const ojtFeeApplied = hasOJT ? OJT_FEE : 0;

      const totalAssessment =
        tuitionTotal + MISC_FEE + nstpFeeApplied + ojtFeeApplied;

      const minimumDownpayment = Math.round(
        totalAssessment * DOWNPAYMENT_RATE
      );

      const remainingBalance = totalAssessment - minimumDownpayment;

      // ✅ FINAL RESPONSE
      return res.json({
        total_units: totalUnits,
        tuition_per_unit: TUITION_PER_UNIT,
        tuition_total: tuitionTotal,
        misc_fee: MISC_FEE,
        nstp_fee: nstpFeeApplied,
        ojt_fee: ojtFeeApplied,
        total_assessment: totalAssessment,
        minimum_downpayment: minimumDownpayment,
        remaining_balance: remainingBalance,
        message: "✅ Fee breakdown computed successfully",
      });
    });
  });
});
// --- Add near top of enrolleeRoutes.js (after existing requires) ---
const multer = require("multer");
const fs = require("fs");
const path = require("path");

// Upload folder
const UPLOAD_DIR = path.join(__dirname, "..", "uploads", "payments");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Multer storage and file filter (PDF, JPG, PNG) - 10MB limit
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    // we will prefix with a timestamp + random; transaction number will also be included in response
    const ext = path.extname(file.originalname).toLowerCase();
    const name = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, name);
  },
});

const fileFilter = (req, file, cb) => {
  const allowedMimes = [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/jpg",
  ];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error("Invalid file type. Only PDF, PNG, JPG are allowed."));
  }
};

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter,
});

// --------------------------------------------------
// Helper: generate transaction number: PTC + 10 digits
function generateTransactionNumber() {
  // Use timestamp + random to make 10 digits after PTC (not cryptographically unique but good)
  // Example: PTC + (last 10 digits of Date.now() + random)
  const ts = Date.now().toString(); // e.g. 13 digits
  const rand = Math.floor(Math.random() * 900) + 100; // 3-digit random
  const num = (ts + rand).slice(-10);
  return `PTC${num}`;
}

// Helper: compute fee breakdown (same logic as fee-breakdown route)
function computeFees(totalUnits) {
  const TUITION_PER_UNIT = 450;
  const MISC_FEE = 1500;
  const NSTP_FEE = 250;
  const OJT_FEE = 3000;
  const DOWNPAYMENT_RATE = 0.30;

  const tuitionTotal = totalUnits * TUITION_PER_UNIT;
  const totalAssessment = tuitionTotal + MISC_FEE; // NSTP/OJT added at runtime when checking codes
  return { TUITION_PER_UNIT, MISC_FEE, NSTP_FEE, OJT_FEE, DOWNPAYMENT_RATE, tuitionTotal, totalAssessment };
}

// ===================================================
// POST /api/enrollee/submit-payment
// multipart/form-data
// fields: enrollee_id, payment_type (downpayment|full), method, reference_number, amount_paid
// file: proof (single file)
// ===================================================
router.post(
  "/submit-payment",
  upload.single("proof"),
  async (req, res) => {
    try {
      const file = req.file;
      const { enrollee_id, payment_type, method, reference_number } = req.body;
      let amount_paid = parseFloat(req.body.amount_paid);

      // ✅ VALIDATE FILE FIRST (before any other processing)
      if (!file) {
        return res.status(400).json({ message: "Proof file is required" });
      }

      if (!enrollee_id || !payment_type || !method || !reference_number || isNaN(amount_paid)) {
        // cleanup file if uploaded
        if (file) fs.unlinkSync(file.path);
        return res.status(400).json({ message: "Missing required fields" });
      }

      if (!["downpayment", "full"].includes(payment_type)) {
        if (file) fs.unlinkSync(file.path);
        return res.status(400).json({ message: "payment_type must be 'downpayment' or 'full'" });
      }

      // 1) Enrollee exists + has selected subjects
      const sqlEnrollee = `SELECT id, selected_subjects, total_units_selected, used_at, email FROM enrollees WHERE id = ? LIMIT 1`;
      db.query(sqlEnrollee, [enrollee_id], (err, enrolleeRes) => {
        if (err) {
          if (file) fs.unlinkSync(file.path);
          console.error("submit-payment enrollee lookup error:", err);
          return res.status(500).json({ message: "Server error" });
        }
        if (enrolleeRes.length === 0) {
          if (file) fs.unlinkSync(file.path);
          return res.status(404).json({ message: "Enrollee not found" });
        }

        const enrollee = enrolleeRes[0];
        if (!enrollee.selected_subjects || !enrollee.total_units_selected) {
          if (file) fs.unlinkSync(file.path);
          return res.status(400).json({ message: "No selected subjects found. Complete subject selection first." });
        }

        // Prevent reuse if already used (one-time code policy)
        if (enrollee.used_at) {
          if (file) fs.unlinkSync(file.path);
          return res.status(409).json({ message: "Payment is successfully submitted and pending for 24hr-48hr verification." });
        }

        // 2) Duplicate reference check - only check for valid payments (pending or verified)
        // Allow reuse if previous payment was rejected or failed
        const sqlDup = `
          SELECT COUNT(*) AS cnt 
          FROM payments 
          WHERE reference_number = ? 
          AND status IN ('pending', 'verified')
        `;
        db.query(sqlDup, [reference_number], (errDup, dupRes) => {
          if (errDup) {
            if (file) fs.unlinkSync(file.path);
            console.error("reference lookup error:", errDup);
            return res.status(500).json({ message: "Server error" });
          }
          if (dupRes[0].cnt > 0) {
            if (file) fs.unlinkSync(file.path);
            return res.status(409).json({ 
              message: "Duplicate reference number detected. This reference number is already used for a pending or verified payment." 
            });
          }

          // 3) Compute fees
          const subjectIds = JSON.parse(enrollee.selected_subjects);
          // load subject codes to detect NSTP/OJT
          const sqlSubjects = `SELECT code, units FROM subjects WHERE id IN (?)`;
          db.query(sqlSubjects, [subjectIds], (errS, subs) => {
            if (errS) {
              if (file) fs.unlinkSync(file.path);
              console.error("submit-payment subject lookup error:", errS);
              return res.status(500).json({ message: "Server error" });
            }

            let hasNSTP = false;
            let hasOJT = false;
            subs.forEach((s) => {
              if (s.code && s.code.startsWith("NSTP")) hasNSTP = true;
              if (s.code === "OJT") hasOJT = true;
            });

            const totalUnits = enrollee.total_units_selected;
            const feeObj = computeFees(totalUnits);
            const tuitionTotal = feeObj.tuitionTotal;
            const nstpFeeApplied = hasNSTP ? feeObj.NSTP_FEE : 0;
            const ojtFeeApplied = hasOJT ? feeObj.OJT_FEE : 0;
            const totalAssessment = tuitionTotal + feeObj.MISC_FEE + nstpFeeApplied + ojtFeeApplied;
            const minimumDownpayment = Math.round(totalAssessment * feeObj.DOWNPAYMENT_RATE);

            // 4) Validate amount_paid vs type
            if (payment_type === "downpayment") {
              if (amount_paid < minimumDownpayment) {
                if (file) fs.unlinkSync(file.path);
                return res.status(400).json({ message: `Downpayment must be at least ${minimumDownpayment}` });
              }
            } else {
              // full
              if (amount_paid < totalAssessment) {
                if (file) fs.unlinkSync(file.path);
                return res.status(400).json({ message: `Full payment must be at least ${totalAssessment}` });
              }
            }

            // 5) Create provisional enrollment record (use current active academic period)
            const sqlAP = `SELECT id FROM academic_periods WHERE is_active = 1 LIMIT 1`;
            db.query(sqlAP, (errAP, apRes) => {
              if (errAP) {
                if (file) fs.unlinkSync(file.path);
                console.error("academic period lookup error:", errAP);
                return res.status(500).json({ message: "Server error" });
              }
              if (apRes.length === 0) {
                if (file) fs.unlinkSync(file.path);
                return res.status(500).json({ message: "No active academic period configured" });
              }
              const academic_period_id = apRes[0].id;

              const insertEnrollSql = `INSERT INTO enrollments (enrollee_id, academic_period_id, status, created_at) VALUES (?, ?, ?, NOW())`;
              db.query(insertEnrollSql, [enrollee_id, academic_period_id, "pending"], (errIE, insertEnrollRes) => {
                if (errIE) {
                  if (file) fs.unlinkSync(file.path);
                  console.error("❌ Insert enrolment error:", errIE);
                  console.error("   SQL Error Code:", errIE.code);
                  console.error("   SQL Error Message:", errIE.sqlMessage);
                  if (!res.headersSent) {
                    return res.status(500).json({ 
                      message: "Server error while creating enrollment",
                      error: errIE.message,
                      sqlError: errIE.sqlMessage 
                    });
                  }
                  return;
                }
                
                if (!insertEnrollRes || !insertEnrollRes.insertId) {
                  if (file) fs.unlinkSync(file.path);
                  console.error("❌ Enrollment insert failed - no insertId returned");
                  if (!res.headersSent) {
                    return res.status(500).json({ message: "Server error: Enrollment creation failed" });
                  }
                  return;
                }
                
                const enrollment_id = insertEnrollRes.insertId;
                console.log("✅ Enrollment created:", enrollment_id);

                // 6) Generate transaction number and build payment record
                const transactionNumber = generateTransactionNumber();

                const balance = parseFloat((totalAssessment - amount_paid).toFixed(2));

                const proof_path = file ? path.join("uploads", "payments", path.basename(file.path)) : null;

                // Look up student_id and user_id from students table via email (for existing students)
                const lookupStudentSql = `SELECT id, user_id FROM students WHERE email = ? LIMIT 1`;
                db.query(lookupStudentSql, [enrollee.email], (errLookup, studentRows) => {
                  const student_id = (studentRows && studentRows.length > 0) ? studentRows[0].id : null;
                  const student_user_id = (studentRows && studentRows.length > 0) ? studentRows[0].user_id : null;

                  const insertPaymentSql = `
                    INSERT INTO payments
                    (student_id, enrollee_id, enrollment_id, amount_paid, total_payable, balance, payment_type, method, reference_number, proof_path, status, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
                  `;

                  db.query(
                    insertPaymentSql,
                    [
                      student_id,
                      enrollee_id,
                      enrollment_id,
                      amount_paid.toFixed(2),
                      totalAssessment.toFixed(2),
                      balance.toFixed(2),
                      payment_type,
                      method,
                      reference_number,
                      proof_path,
                      "pending",
                    ],
                    (errP, insertPRes) => {
                    if (errP) {
                      // cleanup: remove uploaded file & created enrolment
                      if (file) fs.unlinkSync(file.path);
                      const delEnroll = `DELETE FROM enrollments WHERE id = ?`;
                      db.query(delEnroll, [enrollment_id], () => {
                        console.error("❌ Payment insert error:", errP);
                        console.error("   SQL Error Code:", errP.code);
                        console.error("   SQL Error Message:", errP.sqlMessage);
                        console.error("   SQL Query:", insertPaymentSql);
                        console.error("   Parameters:", [
                          student_id,
                          enrollee_id,
                          enrollment_id,
                          amount_paid.toFixed(2),
                          totalAssessment.toFixed(2),
                          balance.toFixed(2),
                          payment_type,
                          method,
                          reference_number,
                          proof_path,
                          "pending",
                        ]);
                        if (!res.headersSent) {
                          return res.status(500).json({ 
                            message: "Server error while saving payment",
                            error: errP.message,
                            sqlError: errP.sqlMessage 
                          });
                        }
                      });
                      return;
                    }

                    console.log("✅ Payment created successfully:", {
                      payment_id: insertPRes.insertId,
                      enrollee_id,
                      enrollment_id,
                      status: "pending",
                      amount_paid,
                      reference_number
                    });

                    // 7) Lock enrollee code (one-time use)
                    const updEnrolleeSql = `UPDATE enrollees SET used_at = NOW(), status = 'payment_submitted' WHERE id = ?`;
                    db.query(updEnrolleeSql, [enrollee_id], (updErr) => {
                      if (updErr) {
                        console.error("⚠️ Failed to update enrollee status:", updErr);
                      } else {
                        console.log("✅ Enrollee status updated to 'payment_submitted'");
                      }
                    });

                    // 8) Success response - build receipt
                    const paymentRecordId = insertPRes.insertId;

                    const receipt = {
                      transaction_number: transactionNumber,
                      payment_id: paymentRecordId,
                      enrollment_id,
                      enrollee_id,
                      total_assessment: parseFloat(totalAssessment.toFixed(2)),
                      amount_paid: parseFloat(amount_paid.toFixed(2)),
                      balance: parseFloat(balance.toFixed(2)),
                      payment_type,
                      method,
                      reference_number,
                      proof_path,
                      status: "pending",
                      created_at: new Date(),
                    };

                    // rename the uploaded file to include transactionNumber (optional but helpful)
                    if (file) {
                      const newFilename = `${transactionNumber}-${path.basename(file.path)}`;
                      const newPath = path.join(UPLOAD_DIR, newFilename);
                      fs.renameSync(file.path, newPath);
                      // update DB with new path
                      const newProofPathRel = path.join("uploads", "payments", newFilename);
                      db.query(`UPDATE payments SET proof_path = ? WHERE id = ?`, [newProofPathRel, paymentRecordId]);
                      receipt.proof_path = newProofPathRel;
                    }

                    // Persist transaction number if column exists
                    ensureTransactionNumberColumn((hasCol) => {
                      if (hasCol) {
                        db.query(
                          "UPDATE payments SET transaction_number = ? WHERE id = ?",
                          [transactionNumber, paymentRecordId],
                          () => {}
                        );
                      }
                      // Log activity (use student's user_id if available)
                      logActivity(student_user_id, "submit_payment", "payment", paymentRecordId, `enrollee:${enrollee_id};type:${payment_type}`);
                      
                      // Notify all admins about new payment
                      const notifyAdminsSql = `
                        INSERT INTO notifications (user_id, title, message)
                        SELECT id, 'New Payment Submitted', ?
                        FROM users WHERE role = 'admin'
                      `;
                      const notifMessage = `A new payment of ₱${amount_paid.toLocaleString()} has been submitted and is pending verification. Reference: ${reference_number}`;
                      db.query(notifyAdminsSql, [notifMessage], (notifErr) => {
                        if (notifErr) {
                          console.error("Failed to notify admins:", notifErr);
                        }
                      });
                      
                      return res.json({
                        message: "✅ Payment submitted and saved as pending verification.",
                        receipt,
                      });
                    });

                  }
                ); // end insert payment
                }); // end student lookup
              }); // end insert enrollment
            }); // end academic period
          }); // end subject lookup
        }); // end dup check
      }); // end enrollee query
    } catch (ex) {
      // multer errors will be catched here
      console.error("submit-payment unexpected error:", ex);
      return res.status(500).json({ message: ex.message || "Server error" });
    }
  }
);

// ===================================================
// GET /api/enrollee/receipt/:transaction_number
// Returns the saved payment record and enrollment info if available
// ===================================================
router.get("/receipt/:transaction_number", (req, res) => {
  const { transaction_number } = req.params;
  if (!transaction_number) return res.status(400).json({ message: "transaction_number is required" });

  // Find payment by proof file name (we used transactionNumber prefix in filename), or by reference_number
  // We'll search payments for proof_path that contains the transaction_number
  const lookup = (hasTxnCol) => {
    const sql = hasTxnCol
      ? `
        SELECT p.*, e.selected_subjects, e.total_units_selected
        FROM payments p
        LEFT JOIN enrollments en ON en.id = p.enrollment_id
        LEFT JOIN enrollees e ON e.id = p.enrollee_id
        WHERE p.transaction_number = ?
        OR p.reference_number = ?
        OR p.proof_path LIKE ?
        LIMIT 1
      `
      : `
        SELECT p.*, e.selected_subjects, e.total_units_selected
        FROM payments p
        LEFT JOIN enrollments en ON en.id = p.enrollment_id
        LEFT JOIN enrollees e ON e.id = p.enrollee_id
        WHERE p.reference_number = ?
        OR p.proof_path LIKE ?
        LIMIT 1
      `;
    const likePattern = `%${transaction_number}%`;
    const params = hasTxnCol ? [transaction_number, transaction_number, likePattern] : [transaction_number, likePattern];
    db.query(sql, params, (err, results) => {
      if (err) {
        console.error("receipt lookup error:", err);
        return res.status(500).json({ message: "Server error" });
      }
      if (results.length === 0) return res.status(404).json({ message: "Receipt not found" });

      const p = results[0];
      return res.json({
        payment: {
          id: p.id,
          student_id: p.student_id,
          enrollee_id: p.enrollee_id,
          enrollment_id: p.enrollment_id,
          amount_paid: p.amount_paid,
          total_payable: p.total_payable,
          balance: p.balance,
          payment_type: p.payment_type,
          method: p.method,
          reference_number: p.reference_number,
          proof_path: p.proof_path,
          status: p.status,
          verified_by: p.verified_by,
          verified_at: p.verified_at,
          created_at: p.created_at,
        },
        enrollee_selected_subjects: p.selected_subjects ? JSON.parse(p.selected_subjects) : null,
        total_units_selected: p.total_units_selected,
      });
    });
  };

  ensureTransactionNumberColumn((hasCol) => lookup(hasCol));
});
router.get(
  "/pending-payments",
  authenticate,
  requireRoles("admin", "cashier", "supervisor"),
  (req, res) => {
  const sql = `
    SELECT 
      p.id AS payment_id,
      p.enrollment_id,
      p.enrollee_id,
      p.amount_paid,
      p.total_payable,
      p.balance,
      p.payment_type,
      p.method,
      p.reference_number,
      p.proof_path,
      p.status,
      p.created_at,
      e.full_name AS enrollee_name,
      e.email
    FROM payments p
    LEFT JOIN enrollees e ON e.id = p.enrollee_id
    WHERE p.status = 'pending'
    ORDER BY p.created_at ASC
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error("Pending payments fetch error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    return res.json({
      count: results.length,
      payments: results,
    });
  });
});

// ===================================================
// START ENROLLMENT FOR EXISTING STUDENT
// POST /api/enrollee/start-enrollment-student
// For existing students who want to enroll for a new semester
// Requires authentication (student role)
// ===================================================
router.post("/start-enrollment-student", authenticate, requireRoles("student"), (req, res) => {
  const userId = req.user.id;
  const { student_type, year_level } = req.body;

  console.log(`📋 POST /api/enrollee/start-enrollment-student - Request from user ${userId}`);

  // 1) Get student info
  const studentSql = `
    SELECT s.id AS student_id, s.student_id AS student_number, s.first_name, s.last_name, 
           s.email, s.course_id, s.year_level, s.current_semester, s.academic_status,
           c.code AS course_code, c.name AS course_name
    FROM students s
    LEFT JOIN courses c ON c.id = s.course_id
    WHERE s.user_id = ? AND s.is_active = 1
    LIMIT 1
  `;

  db.query(studentSql, [userId], (err, studentRows) => {
    if (err) {
      console.error("❌ Student lookup error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (studentRows.length === 0) {
      return res.status(404).json({ message: "Student record not found" });
    }

    const student = studentRows[0];
    const courseId = student.course_id;
    const courseCode = student.course_code;
    const studentEmail = student.email;
    const studentYearLevel = year_level || student.year_level;
    const academicStatus = student.academic_status; // 'regular', 'irregular', 'probation', 'suspended'

    if (!courseId || !courseCode) {
      return res.status(400).json({ message: "Student has no course assigned" });
    }

    console.log(`   👤 Student: ${student.student_number}, Course: ${courseCode}, Year Level: ${studentYearLevel}, Academic Status: ${academicStatus}`);

    // 2) Check if all currently enrolled subjects are passed
    // First, get the current active academic period
    const getActivePeriodSql = `SELECT id, academic_year, semester FROM academic_periods WHERE is_active = 1 LIMIT 1`;
    
    db.query(getActivePeriodSql, [], (errAP, apRows) => {
      if (errAP) {
        console.error("❌ Academic period lookup error:", errAP);
        return res.status(500).json({ message: "Server error" });
      }

      if (apRows.length === 0) {
        console.log(`   ⚠️ No active academic period configured.`);
        return res.status(500).json({ message: "No active academic period configured" });
      }

      const activePeriod = apRows[0];
      console.log(`   📅 Active Academic Period: ${activePeriod.academic_year} - ${activePeriod.semester}`);

      // Check for FAILED or INC grades in currently enrolled subjects for the active period
      const checkGradesSql = `
        SELECT DISTINCT g.grade_status, s.code AS subject_code, s.title AS subject_title
        FROM enrollments en
        JOIN academic_periods ap ON ap.id = en.academic_period_id
        JOIN enrollment_subjects es ON es.enrollment_id = en.id
        JOIN subjects s ON s.id = es.subject_id
        LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ap.id
        WHERE en.student_id = ?
          AND ap.id = ?
          AND en.status IN ('approved', 'pending')
          AND (g.grade_status = 'FAILED' OR g.grade_status = 'INC')
        LIMIT 1
      `;

      db.query(checkGradesSql, [student.student_id, student.student_id, activePeriod.id], (errG, gradeRows) => {
        if (errG) {
          console.error("❌ Grade check error:", errG);
          return res.status(500).json({ message: "Server error" });
        }

        if (gradeRows.length > 0) {
          console.log(`   ⚠️ Student has failed or incomplete subjects in current enrollment. Cannot enroll online.`);
          
          // Create notification for student about enrollment eligibility
          const getStudentUserIdSql = `SELECT user_id FROM students WHERE id = ? LIMIT 1`;
          db.query(getStudentUserIdSql, [student.student_id], (errUser, userRows) => {
            if (!errUser && userRows.length > 0 && userRows[0].user_id) {
              const notificationTitle = "Enrollment Eligibility";
              const notificationMessage = "You have failed or incomplete subjects. Please proceed to the PTC campus to process your enrollment.";
              
              const insertNotif = `
                INSERT INTO notifications (user_id, title, message)
                VALUES (?, ?, ?)
              `;
              db.query(insertNotif, [userRows[0].user_id, notificationTitle, notificationMessage], (errNotif) => {
                if (errNotif) {
                  console.error("Notification creation error:", errNotif);
                }
              });
            }
          });
          
          return res.status(403).json({ 
            message: "Please proceed to the PTC campus to process your enrollment.",
            has_failed_or_incomplete: true
          });
        }

        console.log(`   ✅ All currently enrolled subjects passed. Proceeding with enrollment...`);

        // Create notification for student about enrollment eligibility
        const getStudentUserIdSql = `SELECT user_id FROM students WHERE id = ? LIMIT 1`;
        db.query(getStudentUserIdSql, [student.student_id], (errUser, userRows) => {
          if (!errUser && userRows.length > 0 && userRows[0].user_id) {
            const notificationTitle = "Enrollment Eligibility";
            const notificationMessage = "Congratulations! You have passed all your subjects. You are now eligible for online enrollment.";
            
            const insertNotif = `
              INSERT INTO notifications (user_id, title, message)
              VALUES (?, ?, ?)
            `;
            db.query(insertNotif, [userRows[0].user_id, notificationTitle, notificationMessage], (errNotif) => {
              if (errNotif) {
                console.error("Notification creation error:", errNotif);
              }
            });
          }
        });

        // 3) Find or create enrollee record
        // Also get the original enrollee record (status='converted') to check for credited subjects
        const findEnrolleeSql = `
          SELECT id, status FROM enrollees 
          WHERE email = ? AND status != 'converted'
          ORDER BY created_at DESC
          LIMIT 1
        `;

        // Get original enrollee record including completed_subject_ids (if column exists)
        // Look for the FIRST enrollee record for this email (the one used during initial enrollment)
        // It could have status 'converted', 'payment_submitted', or 'verified' depending on when payment was verified
        const findOriginalEnrolleeSql = `
          SELECT id, selected_subjects, completed_subject_ids, status FROM enrollees 
          WHERE email = ? 
          ORDER BY created_at ASC
          LIMIT 1
        `;

        db.query(findEnrolleeSql, [studentEmail], (errE, enrolleeRows) => {
          if (errE) {
            console.error("❌ Enrollee lookup error:", errE);
            return res.status(500).json({ message: "Server error" });
          }

          // Get original enrollee record to check for subjects that were enrolled
          db.query(findOriginalEnrolleeSql, [studentEmail], (errOrig, origEnrolleeRows) => {
            if (errOrig) {
              console.error("❌ Original enrollee lookup error:", errOrig);
              // Continue without original enrollee info
            }

            let enrolleeId;
            // Determine student type based on academic_status
            // If academic_status is 'irregular', use 'irregular', otherwise use 'regular'
            // But also allow override from request body
            const studentType = student_type || (academicStatus === 'irregular' ? 'irregular' : 'regular');
            
            // Get subjects that were enrolled in the original enrollment (from selected_subjects)
            let originalEnrolledSubjectIds = [];
            let originalCreditedSubjectIds = [];
            if (origEnrolleeRows && origEnrolleeRows.length > 0) {
              if (origEnrolleeRows[0].selected_subjects) {
                try {
                  originalEnrolledSubjectIds = JSON.parse(origEnrolleeRows[0].selected_subjects);
                } catch (e) {
                  console.error("Failed to parse original enrollee selected_subjects:", e);
                }
              }
              // Get credited subjects that were selected during initial enrollment
              if (origEnrolleeRows[0].completed_subject_ids) {
                try {
                  originalCreditedSubjectIds = JSON.parse(origEnrolleeRows[0].completed_subject_ids);
                } catch (e) {
                  console.error("Failed to parse original enrollee completed_subject_ids:", e);
                }
              }
            }

            if (enrolleeRows.length > 0) {
              // Use existing enrollee record but reset used_at for new enrollment
              enrolleeId = enrolleeRows[0].id;
              console.log(`   ✅ Found existing enrollee record: ${enrolleeId}`);
              
              // Reset used_at and status to allow new enrollment
              const resetEnrolleeSql = `UPDATE enrollees SET used_at = NULL, status = 'pending', selected_subjects = NULL, total_units_selected = NULL WHERE id = ?`;
              db.query(resetEnrolleeSql, [enrolleeId], (errReset) => {
                if (errReset) {
                  console.error("⚠️ Failed to reset enrollee record:", errReset);
                } else {
                  console.log(`   ✅ Reset enrollee record for new enrollment`);
                }
              });
            } else {
              // Create new enrollee record for this enrollment
              const fullName = `${student.first_name} ${student.last_name}`.trim();
              const enrollmentCode = `STU${Date.now()}${Math.floor(Math.random() * 1000)}`;
              const createEnrolleeSql = `
                INSERT INTO enrollees 
                (enrollment_code, full_name, email, course_applied, student_type_choice, status, expires_at)
                VALUES (?, ?, ?, ?, ?, 'pending', DATE_ADD(NOW(), INTERVAL 30 DAY))
              `;

              db.query(createEnrolleeSql, [enrollmentCode, fullName, studentEmail, courseCode, studentType], (errC, createRes) => {
                if (errC) {
                  console.error("❌ Failed to create enrollee record:", errC);
                  return res.status(500).json({ message: "Server error while creating enrollment record" });
                }

                enrolleeId = createRes.insertId;
                console.log(`   ✅ Created new enrollee record: ${enrolleeId}`);

              // Continue with enrollment start
              startEnrollmentForStudent(originalEnrolledSubjectIds);
            });
            return;
          }

            // Continue with enrollment start if enrollee record exists
            startEnrollmentForStudent(originalEnrolledSubjectIds);

          function startEnrollmentForStudent(originalEnrolledSubjectIds = []) {
            // 4) Get current active academic period
            const sqlAP = `SELECT id, academic_year, semester FROM academic_periods WHERE is_active = 1 LIMIT 1`;
            db.query(sqlAP, (errAP, apRes) => {
              if (errAP) {
                console.error("❌ Academic period lookup error:", errAP);
                return res.status(500).json({ message: "Server error" });
              }
              if (apRes.length === 0) {
                return res.status(500).json({ message: "No active academic period configured" });
              }
              const activeAP = apRes[0];

              // 5) Load subjects based on student type and year level
              let sqlSubjects;
              let params = [courseId];
              
              // For regular students, calculate the NEXT semester to enroll
              // year_level and current_semester represent what the student is CURRENTLY enrolled in
              // So next enrollment is: same year next sem, or next year 1st sem
              let nextYearLevel = student.year_level;
              let nextSemester = '1st'; // default
              
              console.log(`   📊 Student DB values: year_level=${student.year_level}, current_semester=${student.current_semester}, type=${typeof student.current_semester}`);
              
              if (studentType === "regular") {
                // Calculate next year/semester based on current enrollment
                const currentYear = parseInt(student.year_level) || 1;
                // Convert semester string to number: "1st" -> 1, "2nd" -> 2
                const semStr = student.current_semester || "1st";
                const currentSem = semStr === "2nd" ? 2 : 1;
                
                // The student is CURRENTLY enrolled in year_level/current_semester
                // After passing, they need to enroll for the NEXT semester
                if (currentSem >= 2) {
                  // Currently in 2nd semester, next is next year 1st semester
                  nextYearLevel = Math.min(currentYear + 1, 4);
                  nextSemester = '1st';
                } else {
                  // Currently in 1st semester, next is same year 2nd semester
                  nextYearLevel = currentYear;
                  nextSemester = '2nd';
                }
                
                console.log(`   📚 Regular student: Currently Y${currentYear}/Sem${currentSem} (${semStr}) → Next enrollment Y${nextYearLevel}/${nextSemester}`);
                
                sqlSubjects = `
                  SELECT id, code, title, units, year_level, semester, is_active
                  FROM subjects
                  WHERE course_id = ? AND year_level = ? AND semester = ? AND is_active = 1
                  ORDER BY year_level, semester, id
                `;
                params.push(nextYearLevel, nextSemester);
              } else {
                // irregular: return all active subjects for the course
                sqlSubjects = `
                  SELECT id, code, title, units, year_level, semester, is_active
                  FROM subjects
                  WHERE course_id = ? AND is_active = 1
                  ORDER BY year_level, semester, id
                `;
              }

              console.log(`   🔍 SQL params for subjects: course_id=${params[0]}, year_level=${params[1]}, semester=${params[2]}`);
              db.query(sqlSubjects, params, (errS, subs) => {
                if (errS) {
                  console.error("❌ Subjects lookup error:", errS);
                  return res.status(500).json({ message: "Server error" });
                }
                console.log(`   📚 Found ${subs.length} subjects for Y${params[1]}/${params[2]}`);

                // 6) For irregular students, get currently enrolled subjects and credited subjects
                if (studentType === "irregular") {
                  // Get currently enrolled subjects for active period
                  const getEnrolledSubjectsSql = `
                    SELECT DISTINCT s.id AS subject_id
                    FROM enrollments en
                    JOIN academic_periods ap ON ap.id = en.academic_period_id
                    JOIN enrollment_subjects es ON es.enrollment_id = en.id
                    JOIN subjects s ON s.id = es.subject_id
                    WHERE en.student_id = ?
                      AND ap.id = ?
                      AND en.status IN ('approved', 'pending')
                  `;

                  // Get credited subjects (passed subjects from grades)
                  const getCreditedSubjectsSql = `
                    SELECT DISTINCT subject_id
                    FROM grades
                    WHERE student_id = ?
                      AND grade_status = 'PASSED'
                  `;

                  // Get subjects from ALL previous enrollments (not just current period)
                  // These are subjects the student already enrolled in and should be considered "credited" if passed
                  const getPreviousEnrolledSubjectsSql = `
                    SELECT DISTINCT es.subject_id
                    FROM enrollments en
                    JOIN enrollment_subjects es ON es.enrollment_id = en.id
                    WHERE en.student_id = ?
                      AND en.status IN ('approved', 'pending')
                      AND en.academic_period_id != ?
                  `;

                  db.query(getEnrolledSubjectsSql, [student.student_id, activeAP.id], (errEnrolled, enrolledRows) => {
                    if (errEnrolled) {
                      console.error("❌ Enrolled subjects lookup error:", errEnrolled);
                      // Continue without enrolled subjects info
                    }

                    db.query(getCreditedSubjectsSql, [student.student_id], (errCredited, creditedRows) => {
                      if (errCredited) {
                        console.error("❌ Credited subjects lookup error:", errCredited);
                        // Continue without credited subjects info
                      }

                      db.query(getPreviousEnrolledSubjectsSql, [student.student_id, activeAP.id], (errPrev, prevEnrolledRows) => {
                        if (errPrev) {
                          console.error("❌ Previous enrolled subjects lookup error:", errPrev);
                          // Continue without previous enrolled subjects info
                        }

                        const enrolledSubjectIds = new Set((enrolledRows || []).map(r => r.subject_id));
                        const creditedFromGrades = new Set((creditedRows || []).map(r => r.subject_id));
                        const previousEnrolledSet = new Set((prevEnrolledRows || []).map(r => r.subject_id));
                        
                        // Also include subjects that were enrolled in the original enrollment (from first-time enrollee)
                        // These are subjects the student already took
                        const originalEnrolledSet = new Set(originalEnrolledSubjectIds);
                        
                        // Include credited subjects that were selected during initial enrollment (for irregular students)
                        // These are subjects the student claimed to have completed during new enrollee enrollment
                        const originalCreditedSet = new Set(originalCreditedSubjectIds);
                        
                        // Combine: subjects with PASSED grades OR subjects from previous enrollments OR original enrollment
                        // OR credited subjects from initial enrollment
                        // Subjects from previous enrollments that have PASSED grades are already in creditedFromGrades
                        // But we also include all previous enrolled subjects as they represent subjects student already took
                        const creditedSubjectIds = new Set([
                          ...creditedFromGrades,
                          ...previousEnrolledSet,
                          ...originalEnrolledSet,
                          ...originalCreditedSet,
                        ]);
                        

                        // 7) Prepare response
                        const unitLimit = MAX_UNITS;
                        const subjectList = subs.map((s) => ({
                          id: s.id,
                          code: s.code,
                          title: s.title,
                          units: s.units,
                          year_level: s.year_level,
                          semester: s.semester,
                          selectable: true,
                          is_enrolled: enrolledSubjectIds.has(s.id),
                          is_credited: creditedSubjectIds.has(s.id),
                        }));

                        // 8) Return enrollment preview
                        logActivity(userId, "enrollment_preview", "student", student.student_id, `course:${courseCode};type:${studentType};year:${studentYearLevel}`);
                        return res.json({
                          enrollment_preview: {
                            enrollee_id: enrolleeId,
                            enrollee_name: `${student.first_name} ${student.last_name}`.trim(),
                            course: {
                              id: courseId,
                              code: courseCode,
                              name: student.course_name || courseCode,
                            },
                            student_type: studentType,
                            academic_period: {
                              id: activeAP.id,
                              academic_year: activeAP.academic_year,
                              semester: activeAP.semester,
                            },
                            unit_limit: unitLimit,
                            subjects: subjectList,
                          },
                          message: "✅ Enrollment preview ready. For irregular students, proceed to select subjects.",
                        });
                      });
                    });
                  });
                } else {
                  // Regular students - no need to check enrolled/credited
                  // 7) Prepare response
                  const unitLimit = MAX_UNITS;
                  const subjectList = subs.map((s) => ({
                    id: s.id,
                    code: s.code,
                    title: s.title,
                    units: s.units,
                    year_level: s.year_level,
                    semester: s.semester,
                    selectable: false,
                    is_enrolled: false,
                    is_credited: false,
                  }));

                  // 8) Return enrollment preview
                  logActivity(userId, "enrollment_preview", "student", student.student_id, `course:${courseCode};type:${studentType};year:${studentYearLevel}`);
                  return res.json({
                    enrollment_preview: {
                      enrollee_id: enrolleeId,
                      enrollee_name: `${student.first_name} ${student.last_name}`.trim(),
                      course: {
                        id: courseId,
                        code: courseCode,
                        name: student.course_name || courseCode,
                      },
                      student_type: studentType,
                      academic_period: {
                        id: activeAP.id,
                        academic_year: activeAP.academic_year,
                        semester: activeAP.semester,
                      },
                      unit_limit: unitLimit,
                      subjects: subjectList,
                    },
                    message: "✅ Enrollment preview ready. For irregular students, proceed to select subjects.",
                  });
                }
              });
            });
          }
          });
        });
      });
    });
  });
});


module.exports = router;
