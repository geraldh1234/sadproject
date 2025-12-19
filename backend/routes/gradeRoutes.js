const express = require("express");
const db = require("../config/db");
const { authenticate, requireRoles } = require("../middleware/auth");

const router = express.Router();

// Admin/Supervisor: upsert grade for a student/subject/period
router.post(
  "/",
  authenticate,
  requireRoles("admin", "supervisor"),
  (req, res) => {
    const { student_id, subject_id, academic_period_id, numeric_grade, grade_status } = req.body;
    if (!student_id || !subject_id || !academic_period_id || !grade_status) {
      return res.status(400).json({ message: "student_id, subject_id, academic_period_id, grade_status required" });
    }

    // First, get student's user_id and subject info for notification
    const getStudentInfoSql = `
      SELECT s.user_id, s.student_id AS student_number, sub.code AS subject_code, sub.title AS subject_title
      FROM students s
      CROSS JOIN subjects sub
      WHERE s.id = ? AND sub.id = ?
      LIMIT 1
    `;

    db.query(getStudentInfoSql, [student_id, subject_id], (errInfo, infoRows) => {
      if (errInfo) {
        console.error("Student info lookup error:", errInfo);
        return res.status(500).json({ message: "Server error" });
      }

      const upsert = `
        INSERT INTO grades (student_id, subject_id, academic_period_id, numeric_grade, grade_status)
        VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE numeric_grade = VALUES(numeric_grade), grade_status = VALUES(grade_status)
      `;
      db.query(
        upsert,
        [student_id, subject_id, academic_period_id, numeric_grade || null, grade_status],
        (err) => {
          if (err) {
            console.error("Grade upsert error:", err);
            return res.status(500).json({ message: "Server error" });
          }

          // Create notification for student if user_id exists
          if (infoRows.length > 0 && infoRows[0].user_id) {
            const studentInfo = infoRows[0];
            const notificationTitle = "Grade Updated";
            const notificationMessage = `Your grade for ${studentInfo.subject_code} - ${studentInfo.subject_title} has been updated. Grade: ${numeric_grade || grade_status}`;
            
            const insertNotif = `
              INSERT INTO notifications (user_id, title, message)
              VALUES (?, ?, ?)
            `;
            db.query(insertNotif, [studentInfo.user_id, notificationTitle, notificationMessage], (errNotif) => {
              if (errNotif) {
                console.error("Notification creation error:", errNotif);
                // Don't fail the request if notification fails
              }
            });
          }

          return res.json({ message: "✅ Grade saved" });
        }
      );
    });
  }
);

// Admin/Supervisor: list grades by student
router.get(
  "/student/:student_id",
  authenticate,
  requireRoles("admin", "supervisor"),
  (req, res) => {
    const { student_id } = req.params;
    const sql = `
      SELECT g.*, s.code AS subject_code, s.title, ap.academic_year, ap.semester
      FROM grades g
      JOIN subjects s ON s.id = g.subject_id
      JOIN academic_periods ap ON ap.id = g.academic_period_id
      WHERE g.student_id = ?
      ORDER BY ap.academic_year DESC, ap.semester DESC
    `;
    db.query(sql, [student_id], (err, rows) => {
      if (err) {
        console.error("Grades fetch error:", err);
        return res.status(500).json({ message: "Server error" });
      }
      return res.json({ grades: rows });
    });
  }
);

// Admin/Supervisor: get enrolled subjects with grades for a student by academic period
router.get(
  "/student/:student_id/enrolled",
  authenticate,
  requireRoles("admin", "supervisor"),
  (req, res) => {
    const { student_id } = req.params;
    console.log(`📋 GET /api/grades/student/${student_id}/enrolled - Request received`);
    
    // First, get student info to know course and year level
    // Also check if there are enrollments linked via enrollee_id
    // Check enrollment_status to determine if student is enrolled
    const studentSql = `
      SELECT s.course_id, s.year_level, s.current_semester, s.enrollment_status,
             e.id AS enrollee_id
      FROM students s
      LEFT JOIN enrollees e ON e.email = s.email AND e.status = 'converted'
      WHERE s.id = ?
      LIMIT 1
    `;
    db.query(studentSql, [student_id], (studentErr, studentRows) => {
      if (studentErr) {
        console.error("❌ Student lookup error:", studentErr);
        console.error("   SQL Error:", studentErr.sqlMessage);
        return res.status(500).json({ message: "Server error", error: studentErr.message });
      }
      
      if (studentRows.length === 0) {
        console.error("   ⚠️ Student not found in database");
        return res.status(404).json({ message: "Student not found" });
      }
      
      const student = studentRows[0];
      const courseId = student.course_id;
      const yearLevel = student.year_level;
      const enrolleeId = student.enrollee_id;
      const enrollmentStatus = student.enrollment_status;
      
      console.log(`   👤 Student info: course_id=${courseId}, year_level=${yearLevel}, enrollee_id=${enrolleeId || 'none'}, enrollment_status=${enrollmentStatus}`);
      
      // Try to get enrolled subjects from enrollment_subjects first
      // Include both 'approved' and 'pending' enrollments
      // Check both student_id and enrollee_id (in case enrollment wasn't updated yet)
      let enrolledSql, enrolledParams;
      if (enrolleeId) {
        enrolledSql = `
          SELECT DISTINCT
            ap.id AS academic_period_id,
            ap.academic_year,
            ap.semester,
            s.id AS subject_id,
            s.code AS subject_code,
            s.title AS subject_title,
            s.units,
            g.id AS grade_id,
            g.numeric_grade,
            g.grade_status
          FROM enrollments en
          JOIN academic_periods ap ON ap.id = en.academic_period_id
          JOIN enrollment_subjects es ON es.enrollment_id = en.id
          JOIN subjects s ON s.id = es.subject_id
          LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ap.id
          WHERE (en.student_id = ? OR en.enrollee_id = ?) 
            AND en.status IN ('approved', 'pending')
          ORDER BY ap.academic_year DESC, ap.semester DESC, s.code ASC
        `;
        enrolledParams = [student_id, student_id, enrolleeId];
      } else {
        // Get only the most recent enrollment's subjects
        // First find the most recent enrollment, then get its subjects
        enrolledSql = `
          SELECT DISTINCT
            ap.id AS academic_period_id,
            ap.academic_year,
            ap.semester,
            s.id AS subject_id,
            s.code AS subject_code,
            s.title AS subject_title,
            s.units,
            g.id AS grade_id,
            g.numeric_grade,
            g.grade_status
          FROM enrollments en
          JOIN academic_periods ap ON ap.id = en.academic_period_id
          JOIN enrollment_subjects es ON es.enrollment_id = en.id
          JOIN subjects s ON s.id = es.subject_id
          LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ap.id
          LEFT JOIN students st ON st.id = ?
          LEFT JOIN enrollees e ON e.email = st.email
          WHERE (en.student_id = ? OR en.enrollee_id = e.id) 
            AND en.status IN ('approved', 'pending')
            AND en.id = (
              SELECT en2.id FROM enrollments en2
              LEFT JOIN students st2 ON st2.id = ?
              LEFT JOIN enrollees e2 ON e2.email = st2.email
              WHERE (en2.student_id = ? OR en2.enrollee_id = e2.id)
                AND en2.status IN ('approved', 'pending')
              ORDER BY en2.created_at DESC
              LIMIT 1
            )
          ORDER BY s.code ASC
        `;
        enrolledParams = [student_id, student_id, student_id, student_id, student_id];
      }
      
      db.query(enrolledSql, enrolledParams, (err, rows) => {
        if (err) {
          console.error("❌ Enrolled subjects fetch error:", err);
          console.error("   SQL Error:", err.sqlMessage);
          return res.status(500).json({ message: "Server error", error: err.message });
        }
        
        console.log(`   ✅ Found ${rows.length} enrolled subjects from enrollment_subjects`);
        
        // Always check for enrollments to determine academic periods
        // Then use enrollment_subjects if available, otherwise fall back to course/year level
          let periodsSql, periodsParams;
          if (enrolleeId) {
            periodsSql = `
              SELECT DISTINCT ap.id, ap.academic_year, ap.semester
              FROM enrollments en
              JOIN academic_periods ap ON ap.id = en.academic_period_id
              WHERE (en.student_id = ? OR en.enrollee_id = ?) 
                AND en.status IN ('approved', 'pending')
              ORDER BY ap.academic_year DESC, ap.semester DESC
            `;
            periodsParams = [student_id, enrolleeId];
          } else {
            periodsSql = `
              SELECT DISTINCT ap.id, ap.academic_year, ap.semester
              FROM enrollments en
              JOIN academic_periods ap ON ap.id = en.academic_period_id
              LEFT JOIN students st ON st.id = ?
              LEFT JOIN enrollees e ON e.email = st.email
              WHERE (en.student_id = ? OR en.enrollee_id = e.id) AND en.status IN ('approved', 'pending')
              ORDER BY ap.academic_year DESC, ap.semester DESC
            `;
            periodsParams = [student_id, student_id];
          }
          
          db.query(periodsSql, periodsParams, (periodsErr, periodsRows) => {
          if (periodsErr) {
            console.error("❌ Academic periods fetch error:", periodsErr);
            // If we have rows from enrollment_subjects, return those
            return res.json({ enrolled_subjects: rows });
          }
          
          console.log(`   📅 Found ${periodsRows.length} academic period(s) for student`);
          
          if (periodsRows.length === 0) {
            console.log("   ⚠️ No enrollments found for this student");
            // Even if no enrollments found, if student is enrolled (enrollment_status = 'enrolled'), show subjects
            if (courseId && yearLevel && (enrollmentStatus === 'enrolled' || enrollmentStatus === 'pending')) {
              console.log("   🔄 Student is enrolled but no enrollments in DB. Using current active period...");
              const currentPeriodSql = `SELECT id, academic_year, semester FROM academic_periods WHERE is_active = 1 LIMIT 1`;
              db.query(currentPeriodSql, [], (cpErr, cpRows) => {
                if (!cpErr && cpRows.length > 0) {
                  const currentPeriod = cpRows[0];
                  console.log(`   📅 Using current active period: ${currentPeriod.academic_year} - ${currentPeriod.semester}`);
                  const fallbackSql = `
                    SELECT DISTINCT
                      ? AS academic_period_id,
                      ? AS academic_year,
                      ? AS semester,
                      s.id AS subject_id,
                      s.code AS subject_code,
                      s.title AS subject_title,
                      s.units,
                      g.id AS grade_id,
                      g.numeric_grade,
                      g.grade_status
                    FROM subjects s
                    LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ?
                    WHERE s.course_id = ?
                      AND s.year_level = ?
                      AND s.semester = ?
                      AND s.is_active = 1
                    ORDER BY s.code ASC
                  `;
                  db.query(fallbackSql, [
                    currentPeriod.id, currentPeriod.academic_year, currentPeriod.semester,
                    student_id, currentPeriod.id,
                    courseId, yearLevel, currentPeriod.semester
                  ], (fallbackErr, fallbackRows) => {
                    if (!fallbackErr) {
                      console.log(`   ✅ Found ${fallbackRows.length} subjects from current period fallback`);
                      return res.json({ enrolled_subjects: fallbackRows });
                    } else {
                      console.error("❌ Current period fallback error:", fallbackErr);
                    }
                    return res.json({ enrolled_subjects: [] });
                  });
                } else {
                  return res.json({ enrolled_subjects: [] });
                }
              });
            } else {
              return res.json({ enrolled_subjects: [] });
            }
            return; // Important: return early to prevent further execution
          }
          
          // If we have enrollment_subjects, return those
          if (rows.length > 0) {
            console.log(`   ✅ Returning ${rows.length} subjects from enrollment_subjects`);
            return res.json({ enrolled_subjects: rows });
          }
          
          // Otherwise, fall back to course/year level subjects
          console.log("   ⚠️ No enrollment_subjects found. Using fallback to course/year level subjects...");
          console.log(`   📚 Course ID: ${courseId}, Year Level: ${yearLevel}`);
          
          if (!courseId) {
            console.log("   ⚠️ Student has no course_id set");
            return res.json({ enrolled_subjects: [] });
          }
          
          // For each academic period, get subjects based on course and year level
          const fallbackSql = `
            SELECT DISTINCT
              ap.id AS academic_period_id,
              ap.academic_year,
              ap.semester,
              s.id AS subject_id,
              s.code AS subject_code,
              s.title AS subject_title,
              s.units,
              g.id AS grade_id,
              g.numeric_grade,
              g.grade_status
            FROM academic_periods ap
            CROSS JOIN subjects s
            LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ap.id
            WHERE ap.id IN (${periodsRows.map(() => '?').join(',')})
              AND s.course_id = ?
              AND s.year_level = ?
              AND s.semester = ap.semester
              AND s.is_active = 1
            ORDER BY ap.academic_year DESC, ap.semester DESC, s.code ASC
          `;
          
          const periodIds = periodsRows.map(p => p.id);
          console.log(`   🔍 Querying for subjects: course_id=${courseId}, year_level=${yearLevel}, periods=[${periodIds.join(',')}]`);
          
          db.query(fallbackSql, [student_id, ...periodIds, courseId, yearLevel], (fallbackErr, fallbackRows) => {
            if (fallbackErr) {
              console.error("❌ Fallback subjects fetch error:", fallbackErr);
              console.error("   SQL Error:", fallbackErr.sqlMessage);
              return res.json({ enrolled_subjects: [] });
            }
            
            console.log(`   ✅ Found ${fallbackRows.length} subjects from course/year level fallback`);
            return res.json({ enrolled_subjects: fallbackRows });
          });
        });
      });
    });
  }
);

// Student: get enrolled subjects for current semester
router.get(
  "/my/enrolled",
  authenticate,
  requireRoles("student"),
  (req, res) => {
    const userId = req.user.id;
    console.log(`📋 GET /api/grades/my/enrolled - Request received for user_id: ${userId}`);
    
    // Get student info
    const studentSql = `
      SELECT s.id AS student_id, s.course_id, s.year_level, s.current_semester, s.enrollment_status,
             e.id AS enrollee_id
      FROM students s
      LEFT JOIN enrollees e ON e.email = s.email AND e.status = 'converted'
      WHERE s.user_id = ?
      LIMIT 1
    `;
    
    db.query(studentSql, [userId], (studentErr, studentRows) => {
      if (studentErr) {
        console.error("❌ Student lookup error:", studentErr);
        return res.status(500).json({ message: "Server error" });
      }
      
      if (studentRows.length === 0) {
        return res.status(404).json({ message: "Student record not found" });
      }
      
      const student = studentRows[0];
      const studentId = student.student_id;
      const courseId = student.course_id;
      const yearLevel = student.year_level;
      const enrolleeId = student.enrollee_id;
      const enrollmentStatus = student.enrollment_status;
      const currentSemester = student.current_semester || "1st";
      
      console.log(`   👤 Student ID: ${studentId}, Course ID: ${courseId}, Year Level: ${yearLevel}, Enrollment Status: ${enrollmentStatus}`);
      
      // Get current active academic period
      const currentPeriodSql = `
        SELECT id, academic_year, semester
        FROM academic_periods
        WHERE is_active = 1
        ORDER BY academic_year DESC, semester DESC
        LIMIT 1
      `;
      
      db.query(currentPeriodSql, [], (periodErr, periodRows) => {
        if (periodErr) {
          console.error("❌ Academic period lookup error:", periodErr);
          return res.status(500).json({ message: "Server error" });
        }
        
        if (periodRows.length === 0) {
          return res.json({ enrolled_subjects: [] });
        }
        
        const currentPeriod = periodRows[0];
        console.log(`   📅 Current Period: ${currentPeriod.academic_year} - ${currentPeriod.semester}`);
        
        // Get enrolled subjects for current period
        let enrolledSql, enrolledParams;
        if (enrolleeId) {
          enrolledSql = `
            SELECT DISTINCT
              ap.id AS academic_period_id,
              ap.academic_year,
              ap.semester,
              s.id AS subject_id,
              s.code AS subject_code,
              s.title AS subject_title,
              s.units,
              g.id AS grade_id,
              g.numeric_grade,
              g.grade_status
            FROM enrollments en
            JOIN academic_periods ap ON ap.id = en.academic_period_id
            JOIN enrollment_subjects es ON es.enrollment_id = en.id
            JOIN subjects s ON s.id = es.subject_id
            LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ap.id
            WHERE (en.student_id = ? OR en.enrollee_id = ?) 
              AND en.status IN ('approved', 'pending')
              AND ap.id = ?
            ORDER BY s.code ASC
          `;
          enrolledParams = [studentId, studentId, enrolleeId, currentPeriod.id];
        } else {
          // Get subjects from the most recent enrollment (via student email -> enrollee)
          enrolledSql = `
            SELECT DISTINCT
              ap.id AS academic_period_id,
              ap.academic_year,
              ap.semester,
              s.id AS subject_id,
              s.code AS subject_code,
              s.title AS subject_title,
              s.units,
              g.id AS grade_id,
              g.numeric_grade,
              g.grade_status
            FROM enrollments en
            JOIN academic_periods ap ON ap.id = en.academic_period_id
            JOIN enrollment_subjects es ON es.enrollment_id = en.id
            JOIN subjects s ON s.id = es.subject_id
            LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ap.id
            LEFT JOIN students st ON st.id = ?
            LEFT JOIN enrollees e ON e.email = st.email
            WHERE (en.student_id = ? OR en.enrollee_id = e.id) 
              AND en.status IN ('approved', 'pending')
              AND en.id = (
                SELECT en2.id FROM enrollments en2
                LEFT JOIN students st2 ON st2.id = ?
                LEFT JOIN enrollees e2 ON e2.email = st2.email
                WHERE (en2.student_id = ? OR en2.enrollee_id = e2.id)
                  AND en2.status IN ('approved', 'pending')
                ORDER BY en2.created_at DESC
                LIMIT 1
              )
            ORDER BY s.code ASC
          `;
          enrolledParams = [studentId, studentId, studentId, studentId, studentId];
        }
        
        db.query(enrolledSql, enrolledParams, (err, rows) => {
          if (err) {
            console.error("❌ Enrolled subjects fetch error:", err);
            return res.status(500).json({ message: "Server error" });
          }
          
          console.log(`   ✅ Found ${rows.length} enrolled subjects from enrollment_subjects`);
          
          // If we have enrollment_subjects, return those
          if (rows.length > 0) {
            return res.json({ enrolled_subjects: rows });
          }
          
          // Otherwise, fall back to course/year level subjects if student is enrolled
          console.log("   ⚠️ No enrollment_subjects found. Using fallback to course/year level subjects...");
          
          if (!courseId || !yearLevel) {
            console.log("   ⚠️ Student has no course_id or year_level set");
            return res.json({ enrolled_subjects: [] });
          }
          
          // Check if student is enrolled or pending
          if (enrollmentStatus !== 'enrolled' && enrollmentStatus !== 'pending') {
            console.log(`   ⚠️ Student enrollment status is '${enrollmentStatus}', not enrolled or pending`);
            return res.json({ enrolled_subjects: [] });
          }
          
          // Fallback: get subjects based on course, year level, and current period
          const fallbackSql = `
            SELECT DISTINCT
              ? AS academic_period_id,
              ? AS academic_year,
              ? AS semester,
              s.id AS subject_id,
              s.code AS subject_code,
              s.title AS subject_title,
              s.units,
              g.id AS grade_id,
              g.numeric_grade,
              g.grade_status
            FROM subjects s
            LEFT JOIN grades g ON g.student_id = ? AND g.subject_id = s.id AND g.academic_period_id = ?
            WHERE s.course_id = ?
              AND s.year_level = ?
              AND s.semester = ?
              AND s.is_active = 1
            ORDER BY s.code ASC
          `;
          
          db.query(fallbackSql, [
            currentPeriod.id, currentPeriod.academic_year, currentPeriod.semester,
            studentId, currentPeriod.id,
            courseId, yearLevel, currentPeriod.semester
          ], (fallbackErr, fallbackRows) => {
            if (fallbackErr) {
              console.error("❌ Fallback subjects fetch error:", fallbackErr);
              return res.json({ enrolled_subjects: [] });
            }
            
            console.log(`   ✅ Found ${fallbackRows.length} subjects from course/year level fallback`);
            return res.json({ enrolled_subjects: fallbackRows });
          });
        });
      });
    });
  }
);

// Student: view own grades
router.get(
  "/my",
  authenticate,
  requireRoles("student"),
  (req, res) => {
    const sqlStudent = `SELECT id FROM students WHERE user_id = ? LIMIT 1`;
    db.query(sqlStudent, [req.user.id], (errS, stuRes) => {
      if (errS) return res.status(500).json({ message: "Server error" });
      if (stuRes.length === 0) return res.status(404).json({ message: "Student record not found" });
      const studentId = stuRes[0].id;
      const sql = `
        SELECT g.*, s.code AS subject_code, s.title, ap.academic_year, ap.semester
        FROM grades g
        JOIN subjects s ON s.id = g.subject_id
        JOIN academic_periods ap ON ap.id = g.academic_period_id
        WHERE g.student_id = ?
        ORDER BY ap.academic_year DESC, ap.semester DESC
      `;
      db.query(sql, [studentId], (err, rows) => {
        if (err) {
          console.error("Grades fetch error:", err);
          return res.status(500).json({ message: "Server error" });
        }
        return res.json({ grades: rows });
      });
    });
  }
);

module.exports = router;

