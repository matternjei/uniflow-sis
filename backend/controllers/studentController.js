
exports.getStudent = async (req, res) => {
  try {
    const { id } = req.params;
    // Updated query to explicitly select index_number
    const student = await db.query(
      "SELECT id, name, email, department, index_number FROM students WHERE id = $1",
      [id]
    );

    if (student.rows.length === 0) {
      return res.status(404).json({ message: "Student not found" });
    }

    res.json(student.rows[0]);
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Server Error");
  }
};
