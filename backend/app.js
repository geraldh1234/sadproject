console.log("✅ app.js loaded from:", __dirname);
const express = require("express");
const cors = require("cors");

require("dotenv").config();
const authRoutes = require("./routes/authRoutes")
const enrolleeRoutes = require("./routes/enrolleeRoutes");
const adminPaymentRoutes = require("./routes/adminPaymentRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const studentRoutes = require("./routes/studentRoutes");
const gradeRoutes = require("./routes/gradeRoutes");
const app = express();

app.use(cors());
app.use(express.json());
// serve uploaded files (payment proofs, CORs)
app.use("/uploads", express.static(require("path").join(__dirname, "uploads")));

app.get("/", (req, res) => {
  res.send("✅ Econnect Backend is Running");
});

app.use("/api/auth", authRoutes); 
app.use("/api/enrollee", enrolleeRoutes);
app.use("/api/admin", adminPaymentRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/student", studentRoutes);
app.use("/api/grades", gradeRoutes);
module.exports = app;
