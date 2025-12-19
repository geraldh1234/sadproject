const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");

// Generates a simple COR PDF and returns the relative path saved.
function generateCorPdf({
  studentId,
  fullName,
  courseName,
  academicYear,
  semester,
  subjects = [],
}) {
  const outDir = path.join(__dirname, "..", "uploads", "cor");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const filename = `${studentId || "student"}-${academicYear || "AY"}-${semester || "SEM"}.pdf`;
  const absPath = path.join(outDir, filename);
  const relPath = path.join("uploads", "cor", filename);

  const doc = new PDFDocument();
  doc.pipe(fs.createWriteStream(absPath));

  doc.fontSize(16).text("Certificate of Registration", { align: "center" });
  doc.moveDown();
  doc.fontSize(12).text(`Student ID: ${studentId || "N/A"}`);
  doc.text(`Name: ${fullName || "N/A"}`);
  doc.text(`Course: ${courseName || "N/A"}`);
  doc.text(`Academic Year / Semester: ${academicYear || "N/A"} / ${semester || "N/A"}`);
  doc.moveDown();
  doc.text("Subjects:");

  if (subjects.length === 0) {
    doc.text(" - (no subjects listed)");
  } else {
    subjects.forEach((s) => {
      doc.text(` - ${s.code || ""} ${s.title || ""} (${s.units || 0} units)`);
    });
  }

  doc.end();
  return relPath;
}

module.exports = generateCorPdf;

