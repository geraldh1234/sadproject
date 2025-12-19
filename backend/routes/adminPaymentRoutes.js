const express = require("express");
const path = require("path");
const db = require("../config/db");
const { authenticate, requireRoles } = require("../middleware/auth");

const router = express.Router();

// Protect all admin payment routes
router.use(authenticate);
router.use(requireRoles("admin", "cashier", "supervisor"));

// ===================================================
// GET STUDENT DETAILS BY ID (must come before /students)
// GET /api/admin/students/:id
// ===================================================
router.get("/students/:id", (req, res) => {
  try {
    const { id } = req.params;
    console.log(`📋 GET /api/admin/students/${id} - Request received`);
    console.log(`   User ID: ${req.user?.id}, Role: ${req.user?.role}`);
    
    if (!id || isNaN(id)) {
      console.error("❌ Invalid student ID:", id);
      return res.status(400).json({ message: "Invalid student ID" });
    }
    
    const sql = `
      SELECT 
        s.id,
        s.student_id,
        s.first_name,
        s.middle_name,
        s.last_name,
        s.suffix,
        s.email,
        s.gender,
        s.birthdate,
        s.address,
        s.contact_number,
        s.guardian_name,
        s.guardian_contact,
        s.photo_path,
        s.year_level,
        s.current_semester,
        s.academic_status,
        s.enrollment_status,
        s.enrollment_date,
        s.expected_graduation,
        s.remarks,
        c.id AS course_id,
        c.code AS course_code,
        c.name AS course_name,
        u.id AS user_id
      FROM students s
      LEFT JOIN courses c ON c.id = s.course_id
      LEFT JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.is_active = 1
    `;

    db.query(sql, [parseInt(id)], (err, results) => {
      if (err) {
        console.error("❌ Student details fetch error:", err);
        console.error("   SQL Error Code:", err.code);
        console.error("   SQL Error Message:", err.sqlMessage);
        console.error("   SQL Query:", sql);
        console.error("   Parameters:", [id]);
        return res.status(500).json({ 
          message: "Server error", 
          error: err.message,
          sqlError: err.sqlMessage 
        });
      }

      console.log(`   Query result: ${results.length} student(s) found`);

      if (results.length === 0) {
        console.log(`   ⚠️ No student found with ID: ${id}`);
        return res.status(404).json({ message: "Student not found" });
      }

      console.log(`   ✅ Returning student: ${results[0].student_id} (${results[0].first_name} ${results[0].last_name})`);
      return res.json({ student: results[0] });
    });
  } catch (error) {
    console.error("❌ Unexpected error in /students/:id route:", error);
    return res.status(500).json({ 
      message: "Server error", 
      error: error.message 
    });
  }
});

// ===================================================
// GET ALL ENROLLED STUDENTS
// GET /api/admin/students
// ===================================================
router.get("/students", (req, res) => {
  // Get all active students (not just enrolled) - admin can see all
  const sql = `
    SELECT 
      s.id,
      s.student_id,
      s.first_name,
      s.middle_name,
      s.last_name,
      s.suffix,
      s.email,
      s.gender,
      s.birthdate,
      s.contact_number,
      s.year_level,
      s.current_semester,
      s.academic_status,
      s.enrollment_status,
      s.enrollment_date,
      c.code AS course_code,
      c.name AS course_name,
      u.id AS user_id
    FROM students s
    LEFT JOIN courses c ON c.id = s.course_id
    LEFT JOIN users u ON u.id = s.user_id
    WHERE s.is_active = 1
    ORDER BY s.student_id ASC
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error("❌ Students fetch error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    console.log(`✅ Found ${results.length} active student(s)`);
    return res.json({
      count: results.length,
      students: results,
    });
  });
});

// ===================================================
// UPDATE STUDENT PERSONAL INFORMATION
// PUT /api/admin/students/:id
// ===================================================
router.put("/students/:id", (req, res) => {
  const { id } = req.params;
  const { 
    address, 
    contact_number, 
    guardian_name, 
    guardian_contact,
    email,
    remarks
  } = req.body;

  // Build update fields dynamically
  const updates = [];
  const values = [];

  if (address !== undefined) {
    updates.push("address = ?");
    values.push(address);
  }
  if (contact_number !== undefined) {
    updates.push("contact_number = ?");
    values.push(contact_number);
  }
  if (guardian_name !== undefined) {
    updates.push("guardian_name = ?");
    values.push(guardian_name);
  }
  if (guardian_contact !== undefined) {
    updates.push("guardian_contact = ?");
    values.push(guardian_contact);
  }
  if (email !== undefined) {
    updates.push("email = ?");
    values.push(email);
  }
  if (remarks !== undefined) {
    updates.push("remarks = ?");
    values.push(remarks);
  }

  if (updates.length === 0) {
    return res.status(400).json({ message: "No fields to update" });
  }

  values.push(id); // Add id for WHERE clause

  const sql = `
    UPDATE students 
    SET ${updates.join(", ")}, updated_at = NOW()
    WHERE id = ? AND is_active = 1
  `;

  db.query(sql, values, (err, results) => {
    if (err) {
      console.error("❌ Student update error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (results.affectedRows === 0) {
      return res.status(404).json({ message: "Student not found or no changes made" });
    }

    // Also update email in users table if email was changed
    if (email !== undefined) {
      const updateUserSql = `
        UPDATE users u
        INNER JOIN students s ON s.user_id = u.id
        SET u.email = ?
        WHERE s.id = ?
      `;
      db.query(updateUserSql, [email, id], (errUser) => {
        if (errUser) {
          console.error("⚠️ Warning: Failed to update user email:", errUser);
        }
      });
    }

    console.log(`✅ Updated student ID: ${id}`);
    return res.json({ 
      message: "Student information updated successfully",
      affectedRows: results.affectedRows 
    });
  });
});

// ===================================================
// GET PENDING PAYMENTS
// GET /api/admin/pending-payments
// ===================================================
router.get("/pending-payments", (req, res) => {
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

const bcrypt = require("bcrypt");
const generateStudentID = require("../utils/studentIdGenerator");
const generateRandomPassword = require("../utils/passwordGenerator");
const logActivity = require("../utils/activityLogger");
const generateCorPdf = require("../utils/corGenerator");

function splitName(fullName) {
  if (!fullName) return { first_name: "", last_name: "" };
  const parts = fullName.trim().split(/\s+/);
  const first_name = parts.shift() || "";
  const last_name = parts.length ? parts.join(" ") : first_name;
  return { first_name, last_name };
}

// ===================================================
// POST /api/admin/verify-payment/:payment_id
// ===================================================
router.post("/verify-payment/:payment_id", async (req, res) => {
  const { payment_id } = req.params;
  const admin_id = req.user?.id || null; // from JWT

  console.log("=== VERIFY PAYMENT START ===", { payment_id, admin_id });

  // 1. Load payment + enrollment + enrollee
  const sql = `
    SELECT 
      p.*, 
      en.enrollee_id,
      en.student_id,
      en.academic_period_id,
      e.full_name,
      e.email,
      e.course_applied,
      e.student_type_choice,
      e.selected_year_level,
      ap.id AS academic_period_id,
      ap.academic_year,
      ap.semester,
      c.id AS course_id,
      c.code AS course_code,
      c.name AS course_name,
      s.user_id AS student_user_id,
      s.student_id AS student_number,
      s.first_name AS student_first_name,
      s.last_name AS student_last_name,
      c2.code AS student_course_code,
      c2.name AS student_course_name
    FROM payments p
    JOIN enrollments en ON en.id = p.enrollment_id
    LEFT JOIN enrollees e ON e.id = en.enrollee_id
    LEFT JOIN academic_periods ap ON ap.id = en.academic_period_id
    LEFT JOIN courses c ON c.code = e.course_applied
    LEFT JOIN students s ON s.id = en.student_id
    LEFT JOIN courses c2 ON c2.id = s.course_id
    WHERE p.id = ?
    LIMIT 1
  `;

  try {
    db.query(sql, [payment_id], (err, results) => {
      if (err) {
        console.error("❌ Verify lookup error:", err);
        console.error("Error details:", err.message, err.stack);
        return res.status(500).json({ message: "Server error", error: err.message });
      }

      if (results.length === 0) {
        console.error("❌ Payment not found:", payment_id);
        return res.status(404).json({ message: "Payment not found" });
      }

      const record = results[0];
      console.log("✅ Payment found - Payment ID:", payment_id);
      console.log("📋 Record data:", {
        enrollee_id: record.enrollee_id,
        student_id: record.student_id,
        course_code: record.course_code,
        course_applied: record.course_applied,
        course_id: record.course_id,
        email: record.email,
        full_name: record.full_name,
        status: record.status,
      });

    if (record.status !== "pending") {
      return res
        .status(400)
        .json({ message: "Only pending payments can be verified" });
    }

    // ===================================================
    // ✅ CASE A — NEW STUDENT (HAS ENROLLEE_ID)
    // ===================================================
      if (record.enrollee_id && !record.student_id) {
        console.log("🆕 Processing NEW STUDENT verification");
        // Use async IIFE to handle await
        (async () => {
          try {
            // Validate required fields
            if (!record.course_code && !record.course_applied) {
              console.error("❌ Missing course_code/course_applied for payment:", payment_id);
              return res.status(400).json({ message: "Course information missing" });
            }
            if (!record.email) {
              console.error("❌ Missing email for payment:", payment_id);
              return res.status(400).json({ message: "Email missing" });
            }
            if (!record.full_name) {
              console.error("❌ Missing full_name for payment:", payment_id);
              return res.status(400).json({ message: "Full name missing" });
            }

            // 2. Generate Student ID (use course_applied if course_code is null)
            const courseCodeForId = record.course_code || record.course_applied;
            console.log("🆔 Generating student ID for course:", courseCodeForId);
            const studentID = await generateStudentID(courseCodeForId);
            console.log("✅ Generated student ID:", studentID);
          const { first_name, last_name } = splitName(record.full_name);

          // 3. Generate Temp Password
          const rawPassword = generateRandomPassword(8);
          const hashedPassword = await bcrypt.hash(rawPassword, 10);

          // 4. Check if user already exists (by email)
          const checkUserSql = `SELECT id FROM users WHERE email = ? LIMIT 1`;
          db.query(checkUserSql, [record.email], (errCheck, userCheck) => {
            if (errCheck) {
              console.error("❌ User check error:", errCheck);
              if (!res.headersSent) {
                return res.status(500).json({ message: "Server error", error: errCheck.message });
              }
              return;
            }

            let userId;
            if (userCheck.length > 0) {
              // User already exists, check if student record also exists
              userId = userCheck[0].id;
              console.log("ℹ️ User already exists, using existing ID:", userId);
              
              // Check if student record exists for this user
              const checkStudentSql = `SELECT id, student_id FROM students WHERE user_id = ? LIMIT 1`;
              db.query(checkStudentSql, [userId], (errStuCheck, stuCheck) => {
                if (errStuCheck) {
                  console.error("❌ Student check error:", errStuCheck);
                }
                
                if (stuCheck && stuCheck.length > 0) {
                  // Student already exists - this is a RETURNING student, not NEW
                  // Just update enrollment and payment status
                  console.log("ℹ️ Student record already exists:", stuCheck[0].student_id);
                  
                  const existingStudentId = stuCheck[0].id;
                  const existingStudentNumber = stuCheck[0].student_id;
                  
                  // Get enrollee info for year level (for irregular students)
                  const getEnrolleeSql = `SELECT student_type_choice, selected_year_level, selected_subjects FROM enrollees WHERE id = ? LIMIT 1`;
                  db.query(getEnrolleeSql, [record.enrollee_id], (errEnrInfo, enrInfoRows) => {
                    const enrolleeInfo = enrInfoRows && enrInfoRows.length > 0 ? enrInfoRows[0] : {};
                    const selectedYearLevel = enrolleeInfo.selected_year_level;
                    const selectedSubjects = enrolleeInfo.selected_subjects;
                    
                    // Update enrollment to link to existing student (use enrollee_id = NULL to avoid conflicts)
                    const updEnrollment = `UPDATE enrollments SET student_id = ?, enrollee_id = NULL, status = 'approved' WHERE id = ?`;
                    db.query(updEnrollment, [existingStudentId, record.enrollment_id], (errEnr) => {
                      if (errEnr) {
                        console.error("⚠️ Enrollment update error:", errEnr);
                        // If duplicate key error, the enrollment might already exist for this student
                        // Just update the status
                        if (errEnr.code === 'ER_DUP_ENTRY') {
                          const updStatus = `UPDATE enrollments SET status = 'approved' WHERE id = ?`;
                          db.query(updStatus, [record.enrollment_id]);
                        }
                      }
                      
                      // Create enrollment_subjects entries for the new enrollment
                      if (selectedSubjects) {
                        try {
                          const subjectIds = JSON.parse(selectedSubjects);
                          if (subjectIds.length > 0) {
                            // First delete any existing enrollment_subjects for this enrollment
                            db.query(`DELETE FROM enrollment_subjects WHERE enrollment_id = ?`, [record.enrollment_id], () => {
                              // Then insert the new subjects
                              const placeholders = subjectIds.map(() => "(?, ?)").join(", ");
                              const insertSubs = `INSERT INTO enrollment_subjects (enrollment_id, subject_id) VALUES ${placeholders}`;
                              const values = subjectIds.flatMap((sid) => [record.enrollment_id, sid]);
                              db.query(insertSubs, values, (errSubs) => {
                                if (errSubs) {
                                  console.error("⚠️ enrollment_subjects insert error:", errSubs);
                                } else {
                                  console.log(`✅ Created ${subjectIds.length} enrollment_subjects for enrollment ${record.enrollment_id}`);
                                }
                              });
                            });
                          }
                        } catch (e) {
                          console.error("Failed to parse selected_subjects:", e);
                        }
                      }
                      
                      // Update student year level
                      const getStudentSql = `SELECT year_level, current_semester, academic_status FROM students WHERE id = ? LIMIT 1`;
                      db.query(getStudentSql, [existingStudentId], (errStu, stuRows) => {
                        if (!errStu && stuRows.length > 0) {
                          const currentYear = parseInt(stuRows[0].year_level) || 1;
                          // Convert semester string to number: "1st" -> 1, "2nd" -> 2
                          const semStr = stuRows[0].current_semester || "1st";
                          const currentSem = semStr === "2nd" ? 2 : 1;
                          const studentIsIrregular = stuRows[0].academic_status === 'irregular';
                          
                          let newYear = currentYear;
                          let newSemNum = currentSem;
                          
                          if (studentIsIrregular && selectedYearLevel) {
                            // For irregular students, use the selected year level
                            newYear = selectedYearLevel;
                            newSemNum = 1;
                            console.log(`📋 Irregular student: Using selected year level ${newYear}`);
                          } else {
                            // For regular students, auto-increment semester
                            // If currently in 1st sem, next is 2nd sem same year
                            // If currently in 2nd sem, next is 1st sem next year
                            if (currentSem >= 2) {
                              newYear = Math.min(currentYear + 1, 4);
                              newSemNum = 1;
                            } else {
                              newSemNum = 2;
                            }
                            console.log(`📋 Regular student: Current Y${currentYear}/Sem${currentSem} → Next Y${newYear}/Sem${newSemNum}`);
                          }
                          
                          // Convert back to string format for storage
                          const newSemStr = newSemNum === 2 ? "2nd" : "1st";
                          
                          const updateStudentSql = `UPDATE students SET year_level = ?, current_semester = ?, enrollment_status = 'enrolled' WHERE id = ?`;
                          db.query(updateStudentSql, [newYear, newSemStr, existingStudentId], (errUpd) => {
                            if (errUpd) {
                              console.error("⚠️ Failed to update student year_level:", errUpd);
                            } else {
                              console.log(`✅ Student ${existingStudentId} updated: Year ${newYear}, Semester ${newSemStr}`);
                            }
                          });
                        }
                      });
                      
                      // Update payment status
                      const updPayment = `UPDATE payments SET student_id = ?, status = 'verified', verified_by = ?, verified_at = NOW() WHERE id = ?`;
                      db.query(updPayment, [existingStudentId, admin_id, payment_id]);
                      
                      // Send notification
                      const insertNotif = `INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)`;
                      db.query(insertNotif, [userId, "Payment Verified", "✅ Your payment has been verified and enrollment confirmed."]);
                      
                      logActivity(req.user?.id, "verify_payment_existing", "payment", payment_id);
                      return res.json({
                        message: "✅ Existing student verified and enrolled",
                        student_id: existingStudentNumber,
                        // No temp_password for existing students
                      });
                    });
                  });
                  return; // Important: return here to prevent falling through
                }
                
                // No student record exists, update password and create new student
                const updateUserSql = `UPDATE users SET password_hash = ? WHERE id = ?`;
                db.query(updateUserSql, [hashedPassword, userId], (errUpdate) => {
                  if (errUpdate) {
                    console.error("⚠️ Password update error (non-fatal):", errUpdate);
                  }
                  proceedWithStudentCreation(userId);
                });
              });
              return; // Important: return to prevent falling through
            } else {
              // Create new user
              const insertUser = `
                INSERT INTO users (email, password_hash, role)
                VALUES (?, ?, 'student')
              `;
              db.query(
                insertUser,
                [record.email, hashedPassword],
                (errU, userRes) => {
                  if (errU) {
                    console.error("❌ User insert error:", errU);
                    console.error("Error details:", errU.message, errU.code);
                    if (!res.headersSent) {
                      return res.status(500).json({ 
                        message: "Server error", 
                        error: errU.message,
                        code: errU.code 
                      });
                    }
                    return;
                  }
                  userId = userRes.insertId;
                  console.log("✅ User created, ID:", userId);
                  proceedWithStudentCreation(userId);
                }
              );
            }

            function proceedWithStudentCreation(userId) {
              // 5. Create student profile
              // Get the year_level from the enrollee record (what they enrolled for)
              const enrolleeYearLevel = record.selected_year_level || 1;
              console.log("📋 Creating student with year_level:", enrolleeYearLevel, "from record.selected_year_level:", record.selected_year_level);
              const insertStudent = `
                INSERT INTO students 
                (user_id, student_id, first_name, last_name, email, course_id, year_level, current_semester, academic_status, enrollment_status)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
              `;

              // Get course_id if not available
              if (!record.course_id && courseCodeForId) {
                console.log("🔍 Looking up course_id for code:", courseCodeForId);
                const getCourseId = `SELECT id FROM courses WHERE code = ? LIMIT 1`;
                db.query(getCourseId, [courseCodeForId], (errC, courseRes) => {
                  if (errC) {
                    console.error("❌ Course lookup error:", errC);
                    if (!res.headersSent) {
                      return res.status(500).json({ message: "Course lookup failed", error: errC.message });
                    }
                    return;
                  }
                  if (!courseRes.length) {
                    console.error("❌ Course not found for code:", courseCodeForId);
                    if (!res.headersSent) {
                      return res.status(500).json({ message: "Course not found" });
                    }
                    return;
                  }
                  console.log("✅ Course found, ID:", courseRes[0].id);
                  insertStudentRecord(courseRes[0].id);
                });
              } else {
                console.log("✅ Using existing course_id:", record.course_id);
                insertStudentRecord(record.course_id);
              }

              function insertStudentRecord(courseId) {
                if (!courseId) {
                  console.error("❌ courseId is null/undefined!");
                  if (!res.headersSent) {
                    return res.status(500).json({ message: "Course ID is required" });
                  }
                  return;
                }
                console.log("📝 Inserting student record with course_id:", courseId, "year_level:", enrolleeYearLevel);
                db.query(
                  insertStudent,
                  [
                    userId,
                    studentID,
                    first_name,
                    last_name,
                    record.email,
                    courseId,
                    enrolleeYearLevel,
                    record.student_type_choice || "regular",
                    "enrolled",
                  ],
                  (errS, studentRes) => {
                    if (errS) {
                      console.error("❌ Student insert error:", errS);
                      console.error("Error details:", errS.message, errS.sql);
                      if (!res.headersSent) {
                        return res.status(500).json({ message: "Server error", error: errS.message });
                      }
                      return;
                    }
                    console.log("✅ Student created, ID:", studentRes.insertId);

                    const studentDbId = studentRes.insertId;

                    // 6. Convert enrollment
                    const updEnrollment = `
                      UPDATE enrollments
                      SET student_id = ?, enrollee_id = NULL, status = 'approved'
                      WHERE id = ?
                    `;

                    db.query(
                      updEnrollment,
                      [studentDbId, record.enrollment_id],
                      (errE) => {
                        if (errE) {
                          console.error("Enrollment update error:", errE);
                          if (!res.headersSent) {
                            return res.status(500).json({ message: "Server error" });
                          }
                          return;
                        }

                        // 7. Get selected subjects from enrollee and create enrollment_subjects
                        const sqlEnrollee = `SELECT selected_subjects FROM enrollees WHERE id = ?`;
                        db.query(sqlEnrollee, [record.enrollee_id], (errEnr, enrRes) => {
                          if (errEnr) {
                            console.error("Enrollee lookup error:", errEnr);
                            if (!res.headersSent) {
                              return res.status(500).json({ message: "Server error" });
                            }
                            return;
                          }

                          let subjectIds = [];
                          if (enrRes.length > 0 && enrRes[0].selected_subjects) {
                            try {
                              subjectIds = JSON.parse(enrRes[0].selected_subjects);
                            } catch (e) {
                              console.error("Failed to parse selected_subjects:", e);
                            }
                          }

                          // Create enrollment_subjects entries
                          if (subjectIds.length > 0) {
                            // Build placeholders for bulk insert: (?,?), (?,?), ...
                            const placeholders = subjectIds.map(() => "(?, ?)").join(", ");
                            const insertSubs = `INSERT INTO enrollment_subjects (enrollment_id, subject_id) VALUES ${placeholders}`;
                            const values = subjectIds.flatMap((sid) => [record.enrollment_id, sid]);
                            db.query(insertSubs, values, (errSubs) => {
                              if (errSubs) {
                                console.error("enrollment_subjects insert error:", errSubs);
                                console.error("Error details:", errSubs.message);
                                // Continue anyway
                              }
                              fetchSubjectsForCOR();
                            });
                          } else {
                            fetchSubjectsForCOR();
                          }

                          function fetchSubjectsForCOR() {
                        // 8. Fetch enrolled subjects for COR
                        const sqlSubjects = `
                          SELECT s.code, s.title, s.units
                          FROM enrollment_subjects es
                          JOIN subjects s ON s.id = es.subject_id
                          WHERE es.enrollment_id = ?
                        `;
                        db.query(sqlSubjects, [record.enrollment_id], (errSubs, subs) => {
                          if (errSubs) {
                            console.error("Subjects fetch error:", errSubs);
                            // Continue without subjects in COR
                          }

                          // Create COR record (DB only)
                          const corRelPath = generateCorPdf({
                            studentId: studentID,
                            fullName: record.full_name,
                            courseName: record.course_name || record.course_code,
                            academicYear: record.academic_year,
                            semester: record.semester,
                            subjects: (subs || []).map((s) => ({
                              code: s.code,
                              title: s.title,
                              units: s.units,
                            })),
                          });
                          const insertCOR = `
                            INSERT INTO cor_documents (student_id, enrollment_id, file_path, status)
                            VALUES (?, ?, ?, 'provisional')
                          `;
                          db.query(insertCOR, [
                            studentDbId,
                            record.enrollment_id,
                            corRelPath,
                          ], (errCor) => {
                            if (errCor) console.error("COR insert error:", errCor);
                          });

                          // 9. Update payment
                          const updPayment = `
                            UPDATE payments
                            SET status = 'verified', verified_by = ?, verified_at = NOW()
                            WHERE id = ?
                          `;
                          db.query(updPayment, [admin_id, payment_id]);

                          // 10. Notification
                          const insertNotif = `
                            INSERT INTO notifications (user_id, title, message)
                            VALUES (?, ?, ?)
                          `;
                          db.query(insertNotif, [
                            userId,
                            "Payment verified",
                            "✅ Payment verified. You are now officially enrolled.",
                          ], (errN) => {
                            if (errN) console.error("Notification insert error:", errN);
                          });

                          logActivity(req.user?.id, "verify_payment_new_student", "payment", payment_id, `student_id:${studentID}`);
                          return res.json({
                            message: "✅ New student verified and enrolled",
                            student_id: studentID,
                            temp_password: rawPassword,
                            cor_path: corRelPath,
                          });
                            });
                          }
                        });
                      }
                    );
                  }
                );
              }
            }
          });
        } catch (ex) {
            console.error("❌❌❌ VERIFICATION FATAL ERROR ❌❌❌");
            console.error("Error message:", ex.message);
            console.error("Error stack:", ex.stack);
            console.error("Payment ID:", payment_id);
            if (!res.headersSent) {
              return res.status(500).json({ message: "Server error", error: ex.message });
            }
          }
        })().catch((err) => {
          console.error("❌❌❌ ASYNC IIFE ERROR ❌❌❌");
          console.error("Error:", err.message);
          console.error("Stack:", err.stack);
          if (!res.headersSent) {
            return res.status(500).json({ message: "Server error", error: err.message });
          }
        });
        return;
      }

    // ===================================================
    // ✅ CASE B — RETURNING STUDENT
    // ===================================================
    if (record.student_id) {
      const updEnrollment = `
        UPDATE enrollments SET status = 'approved' WHERE id = ?
      `;
      db.query(updEnrollment, [record.enrollment_id]);

      const updPayment = `
        UPDATE payments
        SET status = 'verified', verified_by = ?, verified_at = NOW()
        WHERE id = ?
      `;
      db.query(updPayment, [admin_id, payment_id]);

      // Get enrollee info to check for year_level selection (for irregular students)
      const getEnrolleeSql = `SELECT student_type_choice, selected_year_level FROM enrollees WHERE id = ? LIMIT 1`;
      db.query(getEnrolleeSql, [record.enrollee_id], (errEnr, enrRows) => {
        const enrolleeInfo = enrRows && enrRows.length > 0 ? enrRows[0] : {};
        const isIrregular = enrolleeInfo.student_type_choice === 'irregular';
        const selectedYearLevel = enrolleeInfo.selected_year_level;

        // Get current student info
        const getStudentSql = `SELECT year_level, current_semester, academic_status FROM students WHERE id = ? LIMIT 1`;
        db.query(getStudentSql, [record.student_id], (errStu, stuRows) => {
          if (!errStu && stuRows.length > 0) {
            const currentYear = parseInt(stuRows[0].year_level) || 1;
            // Convert semester string to number: "1st" -> 1, "2nd" -> 2
            const semStr = stuRows[0].current_semester || "1st";
            const currentSem = semStr === "2nd" ? 2 : 1;
            const studentIsIrregular = stuRows[0].academic_status === 'irregular';
            
            let newYear = currentYear;
            let newSemNum = currentSem;
            
            if (studentIsIrregular && selectedYearLevel) {
              // For irregular students, use the selected year level
              newYear = selectedYearLevel;
              newSemNum = 1; // Reset semester for new year level
              console.log(`📋 Irregular student: Using selected year level ${newYear}`);
            } else {
              // For regular students, auto-increment semester
              if (currentSem >= 2) {
                newYear = Math.min(currentYear + 1, 4); // Cap at 4th year
                newSemNum = 1;
              } else {
                newSemNum = 2;
              }
              console.log(`📋 Regular student: Current Y${currentYear}/Sem${currentSem} → Next Y${newYear}/Sem${newSemNum}`);
            }
            
            // Convert back to string format for storage
            const newSemStr = newSemNum === 2 ? "2nd" : "1st";
            
            const updateStudentSql = `UPDATE students SET year_level = ?, current_semester = ?, enrollment_status = 'enrolled' WHERE id = ?`;
            db.query(updateStudentSql, [newYear, newSemStr, record.student_id], (errUpd) => {
              if (errUpd) {
                console.error("⚠️ Failed to update student year_level:", errUpd);
              } else {
                console.log(`✅ Student ${record.student_id} updated: Year ${newYear}, Semester ${newSemStr}`);
              }
            });
          }
        });
      });

      // Fetch enrolled subjects for COR
      const sqlSubjects = `
        SELECT s.code, s.title, s.units
        FROM enrollment_subjects es
        JOIN subjects s ON s.id = es.subject_id
        WHERE es.enrollment_id = ?
      `;
      db.query(sqlSubjects, [record.enrollment_id], (errSubs, subs) => {
        if (errSubs) {
          console.error("Subjects fetch error:", errSubs);
          // Continue without subjects in COR
        }

        // Generate COR PDF and store path
        const corRelPath = generateCorPdf({
          studentId: record.student_number || record.student_id,
          fullName: `${record.student_first_name || ""} ${record.student_last_name || ""}`.trim(),
          courseName: record.student_course_name || record.course_name || record.course_code,
          academicYear: record.academic_year,
          semester: record.semester,
          subjects: (subs || []).map((s) => ({
            code: s.code,
            title: s.title,
            units: s.units,
          })),
        });
        const insertCOR = `
          INSERT INTO cor_documents (student_id, enrollment_id, file_path, status)
          VALUES (?, ?, ?, 'provisional')
        `;
        db.query(insertCOR, [
          record.student_id,
          record.enrollment_id,
          corRelPath,
        ], (errCor) => {
          if (errCor) console.error("COR insert error:", errCor);
        });

        // Send notification to student
        const insertNotif = `
          INSERT INTO notifications (user_id, title, message)
          VALUES (?, ?, ?)
        `;
        if (record.student_user_id) {
          db.query(insertNotif, [
            record.student_user_id,
            "Payment Verified",
            "✅ Your payment has been verified and your enrollment for this semester is confirmed. You can now download your Certificate of Registration (COR).",
          ], (errN) => {
            if (errN) console.error("Notification insert error:", errN);
          });
        }

        logActivity(req.user?.id, "verify_payment_returning", "payment", payment_id);
        return res.json({ 
          message: "✅ Returning student verified",
          cor_path: corRelPath
        });
      });
      return; // Important: return here to prevent sending response twice
    }

      return res.status(400).json({ message: "Invalid verification state" });
    });
  } catch (error) {
    console.error("❌❌❌ ROUTE HANDLER ERROR ❌❌❌");
    console.error("Error:", error.message);
    console.error("Stack:", error.stack);
    if (!res.headersSent) {
      return res.status(500).json({ message: "Server error", error: error.message });
    }
  }
});
// ===================================================
// POST /api/admin/reject-payment/:payment_id
// ===================================================
router.post("/reject-payment/:payment_id", (req, res) => {
  const { payment_id } = req.params;
  const admin_id = req.user?.id || null;

  // First get payment info to find the student
  const getPaymentSql = `
    SELECT p.*, s.user_id AS student_user_id, e.full_name AS enrollee_name
    FROM payments p
    LEFT JOIN students s ON s.id = p.student_id
    LEFT JOIN enrollees e ON e.id = p.enrollee_id
    WHERE p.id = ?
    LIMIT 1
  `;

  db.query(getPaymentSql, [payment_id], (errGet, paymentRows) => {
    if (errGet) {
      console.error("Get payment error:", errGet);
      return res.status(500).json({ message: "Server error" });
    }

    const payment = paymentRows && paymentRows.length > 0 ? paymentRows[0] : null;

    const sql = `
      UPDATE payments
      SET status = 'rejected', verified_by = ?, verified_at = NOW()
      WHERE id = ?
    `;

    db.query(sql, [admin_id, payment_id], (err) => {
      if (err) {
        console.error("Reject payment error:", err);
        return res.status(500).json({ message: "Server error" });
      }

      // Send notification to student if we have their user_id
      if (payment && payment.student_user_id) {
        const insertNotif = `
          INSERT INTO notifications (user_id, title, message)
          VALUES (?, ?, ?)
        `;
        db.query(insertNotif, [
          payment.student_user_id,
          "Payment Rejected",
          "❌ Your payment has been rejected. Please check your payment details and re-submit with valid proof of payment.",
        ], (errN) => {
          if (errN) console.error("Notification insert error:", errN);
        });
      }

      logActivity(req.user?.id, "reject_payment", "payment", payment_id);
      return res.json({
        message: "❌ Payment rejected. Student may re-upload proof.",
      });
    });
  });
});


module.exports = router;
