
import React, { useState, useEffect } from "react";

const EditStudentModal = ({ studentId, onClose }) => {
  const [studentData, setStudentData] = useState({
    name: "",
    email: "",
    department: "",
    index_number: "", // Initialize state
  });

  useEffect(() => {
    const fetchStudent = async () => {
      try {
        const response = await fetch(`/api/students/${studentId}`);
        const data = await response.json();
        setStudentData({
          name: data.name,
          email: data.email,
          department: data.department,
          index_number: data.index_number, // Bind API data
        });
      } catch (err) {
        console.error(err);
      }
    };

    if (studentId) fetchStudent();
  }, [studentId]);

  const handleChange = (e) => {
    setStudentData({ ...studentData, [e.target.name]: e.target.value });
  };

  return (
    <div className="modal">
      <div className="modal-content">
        <h2>Edit Student</h2>
        <form>
          {/* New Index Number Field - Read Only */}
          <div className="form-group">
            <label>Index Number (Read-Only)</label>
            <input
              type="text"
              name="index_number"
              value={studentData.index_number || ""}
              readOnly
              className="form-control bg-gray-100 cursor-not-allowed" // Visual cue for disabled state
            />
          </div>

          <div className="form-group">
            <label>Name</label>
            <input
              type="text"
              name="name"
              value={studentData.name}
              onChange={handleChange}
              className="form-control"
            />
          </div>
          
          {/* ... existing fields ... */}
          
          <div className="actions">
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="submit">Save Changes</button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditStudentModal;
