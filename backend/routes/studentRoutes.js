const express = require("express");
const db = require("../config/db");
const { authenticate, requireRoles } = require("../middleware/auth");

const router = express.Router();

// Protect all student routes
router.use(authenticate);
router.use(requireRoles("student"));

// GET /api/student/dashboard-summary
router.get("/dashboard-summary", (req, res) => {
  const userId = req.user.id;
  const sqlStudent = `
    SELECT s.id, s.student_id, s.first_name, s.last_name, s.course_id, s.year_level, 
           s.enrollment_status, s.academic_status,
           c.code AS course_code, c.name AS course_name
    FROM students s
    LEFT JOIN courses c ON c.id = s.course_id
    WHERE s.user_id = ?
    LIMIT 1
  `;
  db.query(sqlStudent, [userId], (err, stuRes) => {
    if (err) {
      console.error("Student lookup error:", err);
      return res.status(500).json({ message: "Server error" });
    }
    if (stuRes.length === 0) {
      return res.status(404).json({ message: "Student record not found" });
    }
    const student = stuRes[0];

    // GPA and units via grades and enrollment_subjects
    const sqlGrades = `
      SELECT numeric_grade, grade_status
      FROM grades
      WHERE student_id = ?
    `;
    const sqlUnits = `
      SELECT SUM(sub.units) AS total_units
      FROM enrollment_subjects es
      JOIN enrollments en ON en.id = es.enrollment_id
      JOIN subjects sub ON sub.id = es.subject_id
      WHERE en.student_id = ?
    `;

    db.query(sqlGrades, [student.id], (errG, gRes) => {
      if (errG) {
        console.error("Grades fetch error:", errG);
        return res.status(500).json({ message: "Server error" });
      }
      let gpa = null;
      const graded = gRes.filter((g) => g.numeric_grade !== null);
      if (graded.length > 0) {
        const sum = graded.reduce((s, g) => s + Number(g.numeric_grade), 0);
        gpa = Number((sum / graded.length).toFixed(2));
      }

      db.query(sqlUnits, [student.id], (errU, uRes) => {
        if (errU) {
          console.error("Units fetch error:", errU);
          return res.status(500).json({ message: "Server error" });
        }
        const total_units = uRes[0]?.total_units || 0;

        const has_inc_or_failed = gRes.some(
          (g) => g.grade_status === "INC" || g.grade_status === "FAILED"
        );

        return res.json({
          student_id: student.student_id,
          first_name: student.first_name,
          last_name: student.last_name,
          full_name: `${student.first_name || ''} ${student.last_name || ''}`.trim(),
          course_code: student.course_code,
          course_name: student.course_name,
          academic_status: student.academic_status || 'regular',
          enrollment_status: student.enrollment_status,
          gpa,
          total_units,
          has_inc_or_failed,
        });
      });
    });
  });
});

module.exports = router;

