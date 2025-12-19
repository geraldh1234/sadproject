const db = require("../config/db");

// Format: 25IT00001
function generateStudentID(courseCode) {
  return new Promise((resolve, reject) => {
    const year = new Date().getFullYear().toString().slice(-2); // e.g. "25"

    // build pattern like "25IT%"
    const likePattern = `${year}${courseCode}%`;

    const sql = `
      SELECT student_id
      FROM students
      WHERE student_id LIKE ?
      ORDER BY student_id DESC
      LIMIT 1
    `;

    db.query(sql, [likePattern], (err, results) => {
      if (err) return reject(err);

      let nextNumber = 1;

      if (results.length > 0 && results[0].student_id) {
        const lastId = results[0].student_id; // e.g. 25IT00001
        const lastNumber = parseInt(lastId.slice(-5), 10);
        if (!isNaN(lastNumber)) nextNumber = lastNumber + 1;
      }

      const padded = nextNumber.toString().padStart(5, "0");
      const studentID = `${year}${courseCode}${padded}`;

      resolve(studentID);
    });
  });
}

module.exports = generateStudentID;
