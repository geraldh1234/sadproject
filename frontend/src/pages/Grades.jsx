import { useState } from "react";

export default function Grades({ api }) {
  const [upsertPayload, setUpsertPayload] = useState({
    student_id: 1,
    subject_id: 10,
    academic_period_id: 1,
    numeric_grade: 1.75,
    grade_status: "PASSED",
  });
  const [studentId, setStudentId] = useState(1);
  const [list, setList] = useState([]);
  const [myGrades, setMyGrades] = useState([]);

  const upsert = async () => {
    await api.request("/api/grades", {
      method: "POST",
      token: api.adminToken,
      body: upsertPayload,
    });
    alert("Grade saved");
  };

  const loadByStudent = async () => {
    const data = await api.request(`/api/grades/student/${studentId}`, {
      token: api.adminToken,
    });
    setList(data.grades || []);
  };

  const loadMine = async () => {
    const data = await api.request("/api/grades/my", {
      token: api.studentToken,
    });
    setMyGrades(data.grades || []);
  };

  return (
    <div className="card">
      <h2>Grades</h2>

      <div className="section">
        <h3>Upsert Grade (Admin/Supervisor)</h3>
        {Object.keys(upsertPayload).map((k) => (
          <div key={k}>
            <label>{k}</label>
            <input
              value={upsertPayload[k]}
              onChange={(e) => setUpsertPayload({ ...upsertPayload, [k]: e.target.value })}
            />
          </div>
        ))}
        <button onClick={upsert} disabled={!api.adminToken}>
          Save Grade
        </button>
      </div>

      <div className="section">
        <h3>List Grades by Student (Admin/Supervisor)</h3>
        <label>Student ID</label>
        <input value={studentId} onChange={(e) => setStudentId(e.target.value)} />
        <button onClick={loadByStudent} disabled={!api.adminToken}>
          Load Grades
        </button>
        {list.length > 0 && <pre className="json">{JSON.stringify(list, null, 2)}</pre>}
      </div>

      <div className="section">
        <h3>My Grades (Student)</h3>
        <button onClick={loadMine} disabled={!api.studentToken}>
          Load My Grades
        </button>
        {myGrades.length > 0 && <pre className="json">{JSON.stringify(myGrades, null, 2)}</pre>}
      </div>

      {api.error && <div className="error">{api.error}</div>}
      {api.loading && <div className="info">Loading...</div>}
    </div>
  );
}

