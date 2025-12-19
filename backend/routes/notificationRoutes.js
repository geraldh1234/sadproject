const express = require("express");
const db = require("../config/db");
const { authenticate } = require("../middleware/auth");

const router = express.Router();

// All notification routes require authentication
router.use(authenticate);

// GET /api/notifications
router.get("/", (req, res) => {
  const sql = `
    SELECT id, title, message, is_read, created_at
    FROM notifications
    WHERE user_id = ?
    ORDER BY created_at DESC
  `;
  db.query(sql, [req.user.id], (err, results) => {
    if (err) {
      console.error("Notifications fetch error:", err);
      return res.status(500).json({ message: "Server error" });
    }
    return res.json({ notifications: results });
  });
});

// POST /api/notifications/mark-read
// Body: { ids: [1,2,3] } or { all: true }
router.post("/mark-read", (req, res) => {
  const { ids, all } = req.body;
  if (all) {
    const sql = `UPDATE notifications SET is_read = 1 WHERE user_id = ?`;
    db.query(sql, [req.user.id], (err) => {
      if (err) {
        console.error("Mark all read error:", err);
        return res.status(500).json({ message: "Server error" });
      }
      return res.json({ message: "All notifications marked as read" });
    });
  } else if (Array.isArray(ids) && ids.length > 0) {
    const sql = `UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id IN (?)`;
    db.query(sql, [req.user.id, ids], (err) => {
      if (err) {
        console.error("Mark selected read error:", err);
        return res.status(500).json({ message: "Server error" });
      }
      return res.json({ message: "Selected notifications marked as read" });
    });
  } else {
    return res.status(400).json({ message: "Provide 'all' or 'ids' array" });
  }
});

module.exports = router;

