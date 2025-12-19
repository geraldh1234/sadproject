console.log("✅ authRoutes.js loaded");
const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const db = require("../config/db");

const router = express.Router();

// ✅ ADMIN LOGIN
router.post("/login", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required" });
  }

  const sql = "SELECT * FROM users WHERE email = ? AND role = 'admin'";

  db.query(sql, [email], async (err, results) => {
    if (err) {
      console.error("Login error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (results.length === 0) {
      return res.status(401).json({ message: "Invalid admin credentials" });
    }

    const admin = results[0];
    // Support both bcrypt hashes and plain text passwords (for development/testing)
    let isMatch = false;
    if (admin.password_hash && admin.password_hash.startsWith('$2')) {
      // It's a bcrypt hash
      isMatch = await bcrypt.compare(password, admin.password_hash);
    } else {
      // Plain text password (for development/testing)
      isMatch = password === admin.password_hash;
    }

    if (!isMatch) {
      return res.status(401).json({ message: "Invalid admin credentials" });
    }

    const token = jwt.sign(
      { id: admin.id, role: admin.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      message: "✅ Admin login successful",
      token,
      role: admin.role,
    });
  });
});
router.post("/login-student", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required" });
  }

  // select any user (student role)
  const sql = "SELECT * FROM users WHERE email = ? AND role = 'student'";

  db.query(sql, [email], async (err, results) => {
    if (err) {
      console.error("Student login error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (results.length === 0) {
      return res.status(401).json({ message: "Invalid student credentials" });
    }

    const user = results[0];
    // Support both bcrypt hashes and plain text passwords (for development/testing)
    let isMatch = false;
    if (user.password_hash && user.password_hash.startsWith('$2')) {
      // It's a bcrypt hash
      isMatch = await bcrypt.compare(password, user.password_hash);
    } else {
      // Plain text password (for development/testing)
      isMatch = password === user.password_hash;
    }

    if (!isMatch) {
      return res.status(401).json({ message: "Invalid student credentials" });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      message: "✅ Student login successful",
      token,
      role: user.role,
    });
  });
});
// ✅ STUDENT LOGIN VIA STUDENT_ID
router.post("/login-student-id", (req, res) => {
  const { student_id, password } = req.body;

  if (!student_id || !password) {
    return res.status(400).json({ message: "student_id and password are required" });
  }

  // Trim whitespace from student_id
  const trimmedStudentId = student_id.trim();

  const sql = `
    SELECT u.*, s.student_id as actual_student_id
    FROM users u
    JOIN students s ON s.user_id = u.id
    WHERE s.student_id = ? AND u.role = 'student'
    LIMIT 1
  `;

  db.query(sql, [trimmedStudentId], async (err, results) => {
    if (err) {
      console.error("Student ID login error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (results.length === 0) {
      return res.status(401).json({ message: "Invalid student credentials" });
    }

    const user = results[0];
    // Support both bcrypt hashes and plain text passwords (for development/testing)
    let isMatch = false;
    if (user.password_hash && user.password_hash.startsWith('$2')) {
      // It's a bcrypt hash
      isMatch = await bcrypt.compare(password, user.password_hash);
    } else {
      // Plain text password (for development/testing)
      isMatch = password === user.password_hash;
    }

    if (!isMatch) {
      return res.status(401).json({ message: "Invalid student credentials" });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      message: "✅ Student login successful",
      token,
      role: user.role,
    });
  });
});

// ✅ CHANGE PASSWORD (for both admin and student)
router.post("/change-password", (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const token = authHeader.split(" ")[1];
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ message: "Invalid token" });
  }

  const { current_password, new_password } = req.body;

  if (!current_password || !new_password) {
    return res.status(400).json({ message: "Current and new password are required" });
  }

  if (new_password.length < 6) {
    return res.status(400).json({ message: "New password must be at least 6 characters" });
  }

  const sql = "SELECT * FROM users WHERE id = ?";
  db.query(sql, [decoded.id], async (err, results) => {
    if (err) {
      console.error("Change password error:", err);
      return res.status(500).json({ message: "Server error" });
    }

    if (results.length === 0) {
      return res.status(404).json({ message: "User not found" });
    }

    const user = results[0];

    // Verify current password
    let isMatch = false;
    if (user.password_hash && user.password_hash.startsWith('$2')) {
      isMatch = await bcrypt.compare(current_password, user.password_hash);
    } else {
      isMatch = current_password === user.password_hash;
    }

    if (!isMatch) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }

    // Hash new password and update
    const newHash = await bcrypt.hash(new_password, 10);
    const updateSql = "UPDATE users SET password_hash = ? WHERE id = ?";
    db.query(updateSql, [newHash, decoded.id], (err2) => {
      if (err2) {
        console.error("Update password error:", err2);
        return res.status(500).json({ message: "Server error" });
      }
      res.json({ message: "Password changed successfully" });
    });
  });
});

module.exports = router;
