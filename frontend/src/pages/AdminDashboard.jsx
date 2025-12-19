import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";

export default function AdminDashboard({ api }) {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [students, setStudents] = useState([]);
  const [courses, setCourses] = useState([]);
  const [filteredStudents, setFilteredStudents] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("student_id");
  const [sortOrder, setSortOrder] = useState("asc");
  const [filterCourse, setFilterCourse] = useState("all");
  const [filterYear, setFilterYear] = useState("all");
  const [showNotifications, setShowNotifications] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [studentsPerPage] = useState(50);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [showStudentModal, setShowStudentModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editFormData, setEditFormData] = useState({});
  const [showGradesModal, setShowGradesModal] = useState(false);
  const [enrolledSubjectsData, setEnrolledSubjectsData] = useState([]);
  const [availableSemesters, setAvailableSemesters] = useState([]);
  const [selectedSemester, setSelectedSemester] = useState(null);
  const [gradesLoading, setGradesLoading] = useState(false);
  const [editingGrade, setEditingGrade] = useState(null);
  const [gradeEditForm, setGradeEditForm] = useState({ numeric_grade: "", grade_status: "PASSED" });
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ current: "", newPass: "", confirm: "" });
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState("");

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!api.adminToken) {
      navigate("/admin-login");
    }
  }, [api.adminToken, navigate]);

  // Load students and courses on mount
  useEffect(() => {
    if (api.adminToken) {
      loadStudents();
      loadNotifications();
      loadCourses();
    }
  }, [api.adminToken]);

  // Filter and sort students
  useEffect(() => {
    let filtered = [...students];

    // Search filter
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(
        (s) =>
          s.student_id?.toLowerCase().includes(term) ||
          `${s.first_name} ${s.last_name}`.toLowerCase().includes(term) ||
          s.email?.toLowerCase().includes(term) ||
          s.course_code?.toLowerCase().includes(term)
      );
    }

    // Course filter
    if (filterCourse !== "all") {
      filtered = filtered.filter((s) => s.course_code === filterCourse);
    }

    // Year level filter
    if (filterYear !== "all") {
      filtered = filtered.filter((s) => s.year_level === parseInt(filterYear));
    }

    // Sort
    filtered.sort((a, b) => {
      let aVal = a[sortBy] || "";
      let bVal = b[sortBy] || "";

      if (sortBy === "student_id" || sortBy === "email") {
        aVal = String(aVal).toLowerCase();
        bVal = String(bVal).toLowerCase();
      }

      if (sortOrder === "asc") {
        return aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
      } else {
        return aVal < bVal ? 1 : aVal > bVal ? -1 : 0;
      }
    });

    setFilteredStudents(filtered);
    setCurrentPage(1); // Reset to first page when filters change
  }, [students, searchTerm, filterCourse, filterYear, sortBy, sortOrder]);

  // Pagination calculations
  const indexOfLastStudent = currentPage * studentsPerPage;
  const indexOfFirstStudent = indexOfLastStudent - studentsPerPage;
  const currentStudents = filteredStudents.slice(indexOfFirstStudent, indexOfLastStudent);
  const totalPages = Math.ceil(filteredStudents.length / studentsPerPage);

  const loadStudents = async () => {
    try {
      const data = await api.request("/api/admin/students", {
        token: api.adminToken,
      });
      console.log("Loaded students:", data);
      setStudents(data.students || []);
    } catch (err) {
      console.error("Failed to load students:", err);
    }
  };

  const loadCourses = async () => {
    try {
      const data = await api.request("/api/enrollee/courses/active", {
        token: api.adminToken,
      });
      setCourses(data.courses || []);
    } catch (err) {
      console.error("Failed to load courses:", err);
      // Fallback: extract courses from students if API fails
      const uniqueCourses = [...new Set(students.map((s) => s.course_code).filter(Boolean))];
      setCourses(uniqueCourses.map((code) => ({ code, name: code })));
    }
  };

  const loadNotifications = async () => {
    if (!api.adminToken) return;
    try {
      const data = await api.request("/api/notifications", {
        token: api.adminToken,
      });
      const notifs = data.notifications || [];
      setNotifications(notifs);
      setUnreadCount(notifs.filter((n) => !n.is_read).length);
    } catch (err) {
      console.error("Failed to load notifications:", err);
    }
  };

  const markAllAsRead = async () => {
    if (!api.adminToken) return;
    try {
      await api.request("/api/notifications/mark-read", {
        method: "POST",
        token: api.adminToken,
        body: { all: true },
      });
      loadNotifications(); // Reload to update the counter
    } catch (err) {
      console.error("Failed to mark notifications as read", err);
    }
  };

  const toggleNotifications = async () => {
    const wasOpen = showNotifications;
    setShowNotifications(!showNotifications);
    if (!wasOpen) {
      // Opening the sidebar - load notifications first, then mark all as read
      await loadNotifications();
      await markAllAsRead();
    }
  };

  const logout = () => {
    api.setAdminToken("");
    navigate("/admin-login");
  };

  const changePassword = async () => {
    setPasswordError("");
    setPasswordSuccess("");
    if (!passwordForm.current || !passwordForm.newPass || !passwordForm.confirm) {
      setPasswordError("All fields are required.");
      return;
    }
    if (passwordForm.newPass !== passwordForm.confirm) {
      setPasswordError("New passwords do not match.");
      return;
    }
    if (passwordForm.newPass.length < 6) {
      setPasswordError("New password must be at least 6 characters.");
      return;
    }
    try {
      await api.request("/api/auth/change-password", {
        method: "POST",
        token: api.adminToken,
        body: {
          current_password: passwordForm.current,
          new_password: passwordForm.newPass,
        },
      });
      setPasswordSuccess("Password changed successfully!");
      setPasswordForm({ current: "", newPass: "", confirm: "" });
      setTimeout(() => setShowChangePassword(false), 1500);
    } catch (err) {
      setPasswordError(err.message || "Failed to change password.");
    }
  };

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(field);
      setSortOrder("asc");
    }
  };

  const viewCOR = async (studentId) => {
    // TODO: Implement COR viewing
    alert(`View COR for student ID: ${studentId}`);
  };

  const viewGrades = async (studentId) => {
    try {
      setGradesLoading(true);
      setShowGradesModal(true);
      
      // Find the student to get their current semester
      const student = students.find(s => s.id === studentId);
      
      // Load enrolled subjects with grades for this student
      const data = await api.request(`/api/grades/student/${studentId}/enrolled`, {
        method: "GET",
        token: api.adminToken,
      });
      
      const enrolledSubjects = data.enrolled_subjects || [];
      console.log("📊 Enrolled subjects received:", enrolledSubjects);
      console.log("📊 Number of subjects:", enrolledSubjects.length);
      
      // Get only the most recent semester's subjects
      if (enrolledSubjects.length > 0) {
        // Sort by academic year and semester to find the most recent
        const sorted = [...enrolledSubjects].sort((a, b) => {
          if (a.academic_year !== b.academic_year) {
            return b.academic_year.localeCompare(a.academic_year);
          }
          const semOrder = { "1st": 1, "2nd": 2, "summer": 3 };
          return (semOrder[b.semester] || 0) - (semOrder[a.semester] || 0);
        });
        
        // Get the most recent academic year and semester
        const mostRecentYear = sorted[0].academic_year;
        const mostRecentSem = sorted[0].semester;
        
        // Filter to only show subjects from the most recent semester
        const recentSubjects = enrolledSubjects.filter(
          s => s.academic_year === mostRecentYear && s.semester === mostRecentSem
        );
        
        setEnrolledSubjectsData(recentSubjects);
        setSelectedSemester({
          academic_year: mostRecentYear,
          semester: mostRecentSem,
          label: `${mostRecentYear} - ${mostRecentSem} Semester`,
        });
      } else {
        setEnrolledSubjectsData([]);
        setSelectedSemester(null);
      }
      
      setAvailableSemesters([]);
      
      // Set selected student for display
      setSelectedStudent(student);
      setEditingGrade(null);
    } catch (err) {
      console.error("Failed to load grades:", err);
      alert("Failed to load grades: " + (err.message || "Unknown error"));
      setShowGradesModal(false);
    } finally {
      setGradesLoading(false);
    }
  };

  const handleEditGrade = (subject) => {
    setEditingGrade(subject.subject_id);
    setGradeEditForm({
      numeric_grade: subject.numeric_grade || "",
      grade_status: subject.grade_status || "PASSED",
    });
  };

  const handleCancelEdit = () => {
    setEditingGrade(null);
    setGradeEditForm({ numeric_grade: "", grade_status: "PASSED" });
  };

  const handleSaveGrade = async (subject) => {
    try {
      if (!selectedSemester) {
        alert("Please select a semester first");
        return;
      }

      // Find academic_period_id from the subject data
      const academicPeriodId = subject.academic_period_id;

      await api.request("/api/grades", {
        method: "POST",
        token: api.adminToken,
        body: {
          student_id: selectedStudent.id,
          subject_id: subject.subject_id,
          academic_period_id: academicPeriodId,
          numeric_grade: gradeEditForm.numeric_grade || null,
          grade_status: gradeEditForm.grade_status,
        },
      });

      // Reload enrolled subjects
      const data = await api.request(`/api/grades/student/${selectedStudent.id}/enrolled`, {
        method: "GET",
        token: api.adminToken,
      });
      setEnrolledSubjectsData(data.enrolled_subjects || []);
      setEditingGrade(null);
      alert("Grade saved successfully!");
    } catch (err) {
      console.error("Failed to save grade:", err);
      alert("Failed to save grade: " + (err.message || "Unknown error"));
    }
  };

  const viewStudent = async (studentId) => {
    try {
      console.log("Loading student details for ID:", studentId);
      const data = await api.request(`/api/admin/students/${studentId}`, {
        method: "GET",
        token: api.adminToken,
      });
      console.log("Student data received:", data);
      
      if (!data.student) {
        throw new Error("Student data not found in response");
      }
      
      setSelectedStudent(data.student);
      setEditFormData({
        address: data.student.address || "",
        contact_number: data.student.contact_number || "",
        guardian_name: data.student.guardian_name || "",
        guardian_contact: data.student.guardian_contact || "",
        email: data.student.email || "",
        remarks: data.student.remarks || "",
      });
      setIsEditing(false);
      setShowStudentModal(true);
    } catch (err) {
      console.error("Failed to load student details:", err);
      console.error("Error details:", {
        message: err.message,
        studentId: studentId,
        hasToken: !!api.adminToken,
      });
      alert(`Failed to load student details: ${err.message || "Unknown error"}`);
    }
  };

  const handleEditSave = async () => {
    if (!selectedStudent) return;

    try {
      await api.request(`/api/admin/students/${selectedStudent.id}`, {
        method: "PUT",
        token: api.adminToken,
        body: editFormData,
      });
      
      // Reload students list
      await loadStudents();
      
      // Reload student details
      await viewStudent(selectedStudent.id);
      
      setIsEditing(false);
      alert("Student information updated successfully!");
    } catch (err) {
      console.error("Failed to update student:", err);
      alert("Failed to update student information");
    }
  };

  const handleEditCancel = () => {
    if (selectedStudent) {
      setEditFormData({
        address: selectedStudent.address || "",
        contact_number: selectedStudent.contact_number || "",
        guardian_name: selectedStudent.guardian_name || "",
        guardian_contact: selectedStudent.guardian_contact || "",
        email: selectedStudent.email || "",
        remarks: selectedStudent.remarks || "",
      });
    }
    setIsEditing(false);
  };

  if (!api.adminToken) {
    return null; // Will redirect
  }

  return (
    <div style={{ position: "relative" }}>
      {/* Notifications Sidebar */}
      {showNotifications && (
        <>
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              background: "rgba(0,0,0,0.3)",
              zIndex: 998,
            }}
            onClick={() => setShowNotifications(false)}
          />
          <div
            className="notifications-sidebar"
            style={{
              position: "fixed",
              top: 0,
              right: 0,
              width: "400px",
              height: "100%",
              background: "white",
              boxShadow: "-2px 0 8px rgba(0,0,0,0.1)",
              zIndex: 999,
              overflowY: "auto",
              padding: "20px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <h2>Notifications</h2>
              <button
                onClick={() => setShowNotifications(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  fontSize: "24px",
                  cursor: "pointer",
                  padding: "0",
                  width: "30px",
                  height: "30px",
                }}
              >
                ×
              </button>
            </div>
            <button
              onClick={loadNotifications}
              style={{ marginBottom: 16, padding: "8px 16px", fontSize: "14px" }}
            >
              Refresh
            </button>
            {notifications.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: "12px",
                      background: n.is_read ? "#f9fafb" : "#eff6ff",
                      border: `1px solid ${n.is_read ? "#e5e7eb" : "#bfdbfe"}`,
                      borderRadius: "6px",
                    }}
                  >
                    <div style={{ fontWeight: "600", marginBottom: "4px" }}>{n.title || "Notification"}</div>
                    <div style={{ fontSize: "14px", color: "#6b7280", marginBottom: "4px" }}>{n.message}</div>
                    <div style={{ fontSize: "12px", color: "#9ca3af" }}>
                      {new Date(n.created_at).toLocaleString('en-PH', { 
                        year: 'numeric', 
                        month: '2-digit', 
                        day: '2-digit', 
                        hour: '2-digit', 
                        minute: '2-digit',
                        hour12: false 
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="info">No notifications.</div>
            )}
          </div>
        </>
      )}

      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2>Admin Dashboard</h2>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <button
              onClick={toggleNotifications}
              style={{
                background: "transparent",
                border: "1px solid var(--border)",
                color: "#1b1f1a",
                padding: "8px 12px",
                position: "relative",
                fontSize: "20px",
              }}
              title="Notifications"
            >
              🔔
              {unreadCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: "-4px",
                    right: "-4px",
                    background: "#d32f2f",
                    color: "white",
                    borderRadius: "50%",
                    width: "20px",
                    height: "20px",
                    fontSize: "12px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </button>
            <button onClick={() => setShowChangePassword(true)} style={{ background: "#6b7280" }}>
              Change Password
            </button>
            <button onClick={logout} style={{ background: "#d32f2f" }}>
              Logout
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2>Enrolled Students</h2>
          <button onClick={loadStudents} style={{ padding: "8px 16px" }}>
            Refresh
          </button>
        </div>

        {/* Search and Filters */}
        <div style={{ marginBottom: 20, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            placeholder="Search by Student ID, Name, Email, or Course..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ flex: 1, minWidth: "250px", padding: "8px 12px" }}
          />
          <select
            value={filterCourse}
            onChange={(e) => setFilterCourse(e.target.value)}
            style={{ padding: "8px 12px" }}
          >
            <option value="all">All Courses</option>
            {courses.map((course) => (
              <option key={course.code} value={course.code}>
                {course.code} - {course.name}
              </option>
            ))}
          </select>
          <select
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value)}
            style={{ padding: "8px 12px" }}
          >
            <option value="all">All Years</option>
            <option value="1">1st Year</option>
            <option value="2">2nd Year</option>
            <option value="3">3rd Year</option>
            <option value="4">4th Year</option>
          </select>
        </div>

        {/* Students Table */}
        <div style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th
                  onClick={() => handleSort("student_id")}
                  style={{ cursor: "pointer", userSelect: "none" }}
                >
                  Student ID {sortBy === "student_id" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th
                  onClick={() => handleSort("last_name")}
                  style={{ cursor: "pointer", userSelect: "none" }}
                >
                  Name {sortBy === "last_name" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th
                  onClick={() => handleSort("email")}
                  style={{ cursor: "pointer", userSelect: "none" }}
                >
                  Email {sortBy === "email" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th
                  onClick={() => handleSort("course_code")}
                  style={{ cursor: "pointer", userSelect: "none" }}
                >
                  Course {sortBy === "course_code" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th
                  onClick={() => handleSort("year_level")}
                  style={{ cursor: "pointer", userSelect: "none" }}
                >
                  Year {sortBy === "year_level" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th
                  onClick={() => handleSort("academic_status")}
                  style={{ cursor: "pointer", userSelect: "none" }}
                >
                  Status {sortBy === "academic_status" && (sortOrder === "asc" ? "↑" : "↓")}
                </th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {currentStudents.length > 0 ? (
                currentStudents.map((student) => (
                  <tr key={student.id}>
                    <td>{student.student_id}</td>
                    <td>
                      {student.first_name} {student.middle_name ? student.middle_name + " " : ""}
                      {student.last_name} {student.suffix || ""}
                    </td>
                    <td>{student.email || "-"}</td>
                    <td>{student.course_code || "-"}</td>
                    <td>{student.year_level || "-"}</td>
                    <td>
                      <span className="pill">{student.academic_status || "-"}</span>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          onClick={() => viewStudent(student.id)}
                          style={{ padding: "4px 12px", fontSize: "12px", background: "#2563eb" }}
                        >
                          View
                        </button>
                        <button
                          onClick={() => viewCOR(student.student_id)}
                          style={{ padding: "4px 12px", fontSize: "12px", background: "#65a30d" }}
                        >
                          View COR
                        </button>
                        <button
                          onClick={() => viewGrades(student.id)}
                          style={{ padding: "4px 12px", fontSize: "12px", background: "#7c3aed" }}
                        >
                          View Grades
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" style={{ textAlign: "center", padding: "20px" }}>
                    {students.length === 0 ? (
                      <div>
                        <p>No students found.</p>
                        <p style={{ fontSize: "12px", color: "#6b7280", marginTop: "8px" }}>
                          Check backend terminal for errors or verify students exist in database.
                        </p>
                      </div>
                    ) : (
                      "No students match your filters."
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div style={{ marginTop: 20, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <div style={{ color: "#6b7280", fontSize: "14px" }}>
              Showing {indexOfFirstStudent + 1} to {Math.min(indexOfLastStudent, filteredStudents.length)} of {filteredStudents.length} students
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                style={{ padding: "6px 12px", fontSize: "14px" }}
              >
                First
              </button>
              <button
                onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                disabled={currentPage === 1}
                style={{ padding: "6px 12px", fontSize: "14px" }}
              >
                Previous
              </button>
              <span style={{ padding: "0 8px", fontSize: "14px" }}>
                Page {currentPage} of {totalPages}
              </span>
              <button
                onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                disabled={currentPage === totalPages}
                style={{ padding: "6px 12px", fontSize: "14px" }}
              >
                Next
              </button>
              <button
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
                style={{ padding: "6px 12px", fontSize: "14px" }}
              >
                Last
              </button>
            </div>
          </div>
        )}

        {totalPages === 1 && (
          <div style={{ marginTop: 12, color: "#6b7280", fontSize: "14px" }}>
            Showing {filteredStudents.length} of {students.length} students
          </div>
        )}
      </div>

      {api.error && <div className="error">{api.error}</div>}

      {/* Student Details Modal */}
      {showStudentModal && selectedStudent && (
        <div 
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowStudentModal(false);
              setIsEditing(false);
            }
          }}
        >
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Student Details</h3>
              <button 
                onClick={() => {
                  setShowStudentModal(false);
                  setIsEditing(false);
                }} 
                className="modal-close-btn"
                title="Close"
              >
                &times;
              </button>
            </div>

            <div className="modal-body">
              {!isEditing ? (
                <>
                  {/* View Mode */}
                  <div className="card" style={{ marginBottom: 16 }}>
                    <h4 style={{ marginBottom: 16, color: "#1f2937" }}>Personal Information</h4>
                    <div style={{ display: "grid", gap: 12 }}>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Student ID</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.student_id}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Full Name</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.first_name} {selectedStudent.middle_name || ""} {selectedStudent.last_name} {selectedStudent.suffix || ""}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Email</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.email || "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Gender</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.gender || "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Birthdate</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.birthdate ? new Date(selectedStudent.birthdate).toLocaleDateString() : "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Address</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px", minHeight: "40px" }}>
                          {selectedStudent.address || "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Contact Number</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.contact_number || "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Guardian Name</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.guardian_name || "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Guardian Contact</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.guardian_contact || "-"}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="card" style={{ marginBottom: 16 }}>
                    <h4 style={{ marginBottom: 16, color: "#1f2937" }}>Academic Information</h4>
                    <div style={{ display: "grid", gap: 12 }}>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Course</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.course_code ? `${selectedStudent.course_code} - ${selectedStudent.course_name}` : "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Year Level</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.year_level || "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Semester</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          {selectedStudent.current_semester || "-"}
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Academic Status</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          <span className="pill">{selectedStudent.academic_status || "-"}</span>
                        </div>
                      </div>
                      <div>
                        <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Enrollment Status</label>
                        <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px" }}>
                          <span className="pill">{selectedStudent.enrollment_status || "-"}</span>
                        </div>
                      </div>
                      {selectedStudent.remarks && (
                        <div>
                          <label style={{ fontWeight: "bold", color: "#6b7280", fontSize: "12px" }}>Remarks</label>
                          <div style={{ padding: "8px", background: "#f9fafb", borderRadius: "4px", minHeight: "40px" }}>
                            {selectedStudent.remarks}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button
                      onClick={() => setIsEditing(true)}
                      style={{ padding: "8px 16px", background: "#2563eb" }}
                    >
                      Edit
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Edit Mode */}
                  <div className="card" style={{ marginBottom: 16 }}>
                    <h4 style={{ marginBottom: 16, color: "#1f2937" }}>Edit Personal Information</h4>
                    <div style={{ display: "grid", gap: 12 }}>
                      <div>
                        <label>Email</label>
                        <input
                          type="email"
                          value={editFormData.email || ""}
                          onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                          placeholder="Email address"
                        />
                      </div>
                      <div>
                        <label>Address</label>
                        <textarea
                          value={editFormData.address || ""}
                          onChange={(e) => setEditFormData({ ...editFormData, address: e.target.value })}
                          placeholder="Full address"
                          rows={3}
                          style={{ padding: "8px 12px", fontSize: "14px", borderRadius: "4px", border: "1px solid #d1d5db", fontFamily: "inherit" }}
                        />
                      </div>
                      <div>
                        <label>Contact Number</label>
                        <input
                          type="tel"
                          value={editFormData.contact_number || ""}
                          onChange={(e) => setEditFormData({ ...editFormData, contact_number: e.target.value })}
                          placeholder="Contact number"
                        />
                      </div>
                      <div>
                        <label>Guardian Name</label>
                        <input
                          type="text"
                          value={editFormData.guardian_name || ""}
                          onChange={(e) => setEditFormData({ ...editFormData, guardian_name: e.target.value })}
                          placeholder="Guardian name"
                        />
                      </div>
                      <div>
                        <label>Guardian Contact</label>
                        <input
                          type="tel"
                          value={editFormData.guardian_contact || ""}
                          onChange={(e) => setEditFormData({ ...editFormData, guardian_contact: e.target.value })}
                          placeholder="Guardian contact number"
                        />
                      </div>
                      <div>
                        <label>Remarks</label>
                        <textarea
                          value={editFormData.remarks || ""}
                          onChange={(e) => setEditFormData({ ...editFormData, remarks: e.target.value })}
                          placeholder="Additional remarks"
                          rows={3}
                          style={{ padding: "8px 12px", fontSize: "14px", borderRadius: "4px", border: "1px solid #d1d5db", fontFamily: "inherit" }}
                        />
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button
                      onClick={handleEditCancel}
                      style={{ padding: "8px 16px", background: "#6b7280" }}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleEditSave}
                      style={{ padding: "8px 16px", background: "#10b981" }}
                    >
                      Save Changes
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Grades Modal */}
      {showGradesModal && selectedStudent && (
        <div 
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowGradesModal(false);
              setEnrolledSubjectsData([]);
              setAvailableSemesters([]);
              setSelectedSemester(null);
              setEditingGrade(null);
            }
          }}
        >
          <div className="modal-dialog" style={{ maxWidth: "900px" }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Grades - {selectedStudent.first_name} {selectedStudent.last_name} ({selectedStudent.student_id})</h3>
              <button 
                onClick={() => {
                  setShowGradesModal(false);
                  setEnrolledSubjectsData([]);
                  setAvailableSemesters([]);
                  setSelectedSemester(null);
                  setEditingGrade(null);
                }} 
                className="modal-close-btn"
                title="Close"
              >
                &times;
              </button>
            </div>

            <div className="modal-body">
              {gradesLoading ? (
                <div style={{ textAlign: "center", padding: "40px" }}>
                  <div className="info">Loading grades...</div>
                </div>
              ) : (
                <>
                  {enrolledSubjectsData.length > 0 ? (
                    <>
                      {selectedSemester && (
                        <div className="card">
                          <h4 style={{ marginBottom: 16, color: "#1f2937" }}>
                            Current Enrolled Subjects
                          </h4>
                          {enrolledSubjectsData.length > 0 ? (
                            <div style={{ overflowX: "auto" }}>
                              <table className="table" style={{ width: "100%" }}>
                                <thead>
                                  <tr>
                                    <th>Subject Code</th>
                                    <th>Subject Title</th>
                                    <th>Units</th>
                                    <th>Numeric Grade</th>
                                    <th>Status</th>
                                    <th>Actions</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {enrolledSubjectsData.map((subject, idx) => (
                                      <tr key={idx}>
                                        <td>{subject.subject_code || "-"}</td>
                                        <td>{subject.subject_title || "-"}</td>
                                        <td>{subject.units || "-"}</td>
                                        <td>
                                          {editingGrade === subject.subject_id ? (
                                            <input
                                              type="number"
                                              step="0.01"
                                              min="0"
                                              max="5"
                                              value={gradeEditForm.numeric_grade}
                                              onChange={(e) => setGradeEditForm({ ...gradeEditForm, numeric_grade: e.target.value })}
                                              placeholder="1.0-5.0"
                                              style={{ width: "80px", padding: "4px 8px", fontSize: "14px" }}
                                            />
                                          ) : (
                                            subject.numeric_grade !== null ? (
                                              <strong>{subject.numeric_grade}</strong>
                                            ) : (
                                              <span style={{ color: "#6b7280", fontStyle: "italic" }}>Unavailable</span>
                                            )
                                          )}
                                        </td>
                                        <td>
                                          {editingGrade === subject.subject_id ? (
                                            <select
                                              value={gradeEditForm.grade_status}
                                              onChange={(e) => setGradeEditForm({ ...gradeEditForm, grade_status: e.target.value })}
                                              style={{ padding: "4px 8px", fontSize: "14px" }}
                                            >
                                              <option value="PASSED">PASSED</option>
                                              <option value="FAILED">FAILED</option>
                                              <option value="INC">INC</option>
                                            </select>
                                          ) : (
                                            <span className="pill" style={{
                                              background: subject.grade_status === "PASSED" ? "#d1fae5" :
                                                         subject.grade_status === "FAILED" ? "#fee2e2" :
                                                         subject.grade_status === "INC" ? "#fef3c7" :
                                                         "#e5e7eb",
                                              color: subject.grade_status === "PASSED" ? "#065f46" :
                                                     subject.grade_status === "FAILED" ? "#991b1b" :
                                                     subject.grade_status === "INC" ? "#92400e" :
                                                     "#6b7280"
                                            }}>
                                              {subject.grade_status || "Unavailable"}
                                            </span>
                                          )}
                                        </td>
                                        <td>
                                          {editingGrade === subject.subject_id ? (
                                            <div style={{ display: "flex", gap: 4 }}>
                                              <button
                                                onClick={() => handleSaveGrade(subject)}
                                                style={{ padding: "4px 8px", fontSize: "12px", background: "#10b981" }}
                                              >
                                                Save
                                              </button>
                                              <button
                                                onClick={handleCancelEdit}
                                                style={{ padding: "4px 8px", fontSize: "12px", background: "#6b7280" }}
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          ) : (
                                            <button
                                              onClick={() => handleEditGrade(subject)}
                                              style={{ padding: "4px 8px", fontSize: "12px", background: "#2563eb" }}
                                            >
                                              Edit
                                            </button>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div style={{ padding: "20px", textAlign: "center", color: "#6b7280" }}>
                              No enrolled subjects found for {selectedSemester.label}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ padding: "40px", textAlign: "center", color: "#6b7280" }}>
                      <p>No enrolled subjects available for this student.</p>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showChangePassword && (
        <div className="modal-overlay" onClick={() => setShowChangePassword(false)}>
          <div className="modal-dialog" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Change Password</h3>
              <button className="modal-close-btn" onClick={() => setShowChangePassword(false)}>×</button>
            </div>
            <div className="modal-body">
              <label>Current Password</label>
              <input
                type="password"
                value={passwordForm.current}
                onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                style={{ width: "100%" }}
              />
              <label>New Password</label>
              <input
                type="password"
                value={passwordForm.newPass}
                onChange={(e) => setPasswordForm({ ...passwordForm, newPass: e.target.value })}
                style={{ width: "100%" }}
              />
              <label>Confirm New Password</label>
              <input
                type="password"
                value={passwordForm.confirm}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirm: e.target.value })}
                style={{ width: "100%" }}
              />
              {passwordError && <div className="error">{passwordError}</div>}
              {passwordSuccess && <div className="success">{passwordSuccess}</div>}
              <button onClick={changePassword} style={{ width: "100%", marginTop: 16 }}>
                Change Password
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
