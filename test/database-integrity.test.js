import assert from "node:assert/strict";
import { after, test } from "node:test";
import mysql from "mysql2/promise";

const requiredTestSettings = [
  process.env.TEST_DB_HOST,
  process.env.TEST_DB_NAME,
  process.env.TEST_DB_USER,
];
const testDatabaseIsConfigured = requiredTestSettings.every(
  (setting) => setting !== undefined && setting !== "",
);
const sharesApplicationDatabase =
  process.env.TEST_DB_NAME !== undefined &&
  process.env.TEST_DB_NAME.toLowerCase() ===
    process.env.DB_NAME?.toLowerCase();
const skipReason = sharesApplicationDatabase
  ? "TEST_DB_NAME must identify a database separate from DB_NAME."
  : !testDatabaseIsConfigured
    ? "Configure TEST_DB_* to enable integration tests against a dedicated migrated database."
    : false;

const pool =
  testDatabaseIsConfigured && !sharesApplicationDatabase
    ? mysql.createPool({
        host: process.env.TEST_DB_HOST,
        port: Number.parseInt(process.env.TEST_DB_PORT ?? "3306", 10),
        database: process.env.TEST_DB_NAME,
        user: process.env.TEST_DB_USER,
        password: process.env.TEST_DB_PASSWORD,
        connectionLimit: 3,
        charset: "utf8mb4",
      })
    : undefined;

after(async () => {
  await pool?.end();
});

test(
  "direct SQL insert creates exactly one academic snapshot",
  { skip: skipReason },
  async () => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [course] = await connection.execute(
        "INSERT INTO courses (name) VALUES (?)",
        ["Snapshot integration course"],
      );
      const [student] = await connection.execute(
        "INSERT INTO students (first_name, last_name) VALUES (?, ?)",
        ["Snapshot", "Direct SQL"],
      );
      const [classResult] = await connection.execute(
        `INSERT INTO classes
          (course_id, name, starts_on, ends_on, capacity, status)
         VALUES (?, 'Snapshot class', '2026-01-01', '2027-01-01', 2, 'active')`,
        [course.insertId],
      );
      const [enrollment] = await connection.execute(
        "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
        [classResult.insertId, student.insertId],
      );
      const [[snapshotCount]] = await connection.execute(
        "SELECT COUNT(*) AS total FROM student_academic_records WHERE enrollment_id = ?",
        [enrollment.insertId],
      );
      const [[enrollmentRow]] = await connection.execute(
        "SELECT status FROM enrollments WHERE id = ?",
        [enrollment.insertId],
      );
      assert.equal(enrollmentRow.status, "pending");
      assert.equal(Number(snapshotCount.total), 1);
    } finally {
      await connection.rollback();
      connection.release();
    }
  },
);

test(
  "concurrent confirmations cannot exceed the last vacancy",
  { skip: skipReason },
  async () => {
    const connection = await pool.getConnection();
    const first = await pool.getConnection();
    const second = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [course] = await connection.execute(
        "INSERT INTO courses (name) VALUES (?)",
        ["Concurrent waitlist course"],
      );
      const [studentOne] = await connection.execute(
        "INSERT INTO students (first_name,last_name) VALUES ('One','Candidate')",
      );
      const [studentTwo] = await connection.execute(
        "INSERT INTO students (first_name,last_name) VALUES ('Two','Candidate')",
      );
      const [classResult] = await connection.execute(
        `INSERT INTO classes
          (course_id, name, starts_on, ends_on, capacity, status)
         VALUES (?, 'Concurrent class', '2026-01-01', '2027-01-01', 1, 'active')`,
        [course.insertId],
      );
      const [firstEnrollment] = await connection.execute(
        "INSERT INTO enrollments (class_id,student_id,status) VALUES (?,?,'pending')",
        [classResult.insertId, studentOne.insertId],
      );
      const [secondEnrollment] = await connection.execute(
        "INSERT INTO enrollments (class_id,student_id,status) VALUES (?,?,'pending')",
        [classResult.insertId, studentTwo.insertId],
      );
      await connection.commit();

      // Let each statement use autocommit so a lock waiter never blocks the
      // test from committing the transaction that owns the class row lock.
      const results = await Promise.allSettled([
        first.execute("UPDATE enrollments SET status='confirmed' WHERE id=?", [firstEnrollment.insertId]),
        second.execute("UPDATE enrollments SET status='confirmed' WHERE id=?", [secondEnrollment.insertId]),
      ]);

      const successCount = results.filter((result) => result.status === "fulfilled").length;
      const rejectionCount = results.filter((result) => result.status === "rejected").length;
      const [[capacity]] = await connection.execute(
        "SELECT enrolled_count, capacity FROM classes WHERE id=?",
        [classResult.insertId],
      );
      const [[confirmed]] = await connection.execute(
        "SELECT COUNT(*) AS total FROM enrollments WHERE class_id=? AND status='confirmed'",
        [classResult.insertId],
      );
      assert.equal(successCount, 1);
      assert.equal(rejectionCount, 1);
      assert.equal(Number(capacity.enrolled_count), 1);
      assert.equal(Number(capacity.capacity), 1);
      assert.equal(Number(confirmed.total), 1);

      await connection.beginTransaction();
      await connection.execute("DELETE FROM waitlist_history WHERE entry_id IN (SELECT id FROM waitlist_entries WHERE class_id = ?)", [classResult.insertId]);
    } finally {
      if (connection) {
        try { await connection.rollback(); } catch {}
      }
      connection.release();
      first.release();
      second.release();
    }
  },
);

test(
  "database enforces academic uniqueness, capacity, and cross-class integrity",
  { skip: skipReason },
  async () => {
    const connection = await pool.getConnection();
    let transactionStarted = false;

    try {
      await connection.beginTransaction();
      transactionStarted = true;

      const [courseResult] = await connection.execute(
        "INSERT INTO courses (name) VALUES (?)",
        ["Integration test course"],
      );
      const curriculumValues = [
        courseResult.insertId,
        "Integration module one",
        "Module description",
        "0.00",
        "12.50",
        "Program contents",
      ];
      await connection.execute(
        `INSERT INTO course_modules
          (course_id, name, description, theory_hours, practice_hours, contents, position)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        curriculumValues,
      );
      await connection.execute(
        `INSERT INTO course_modules
          (course_id, name, description, theory_hours, practice_hours, contents, position)
         VALUES (?, ?, ?, ?, ?, ?, 2)`,
        [...curriculumValues.slice(0, 1), "Integration module two", ...curriculumValues.slice(2)],
      );
      await assert.rejects(
        connection.execute(
          `INSERT INTO course_modules
            (course_id, name, description, theory_hours, practice_hours, contents, position)
           VALUES (?, ?, ?, ?, ?, ?, 3)`,
          [...curriculumValues.slice(0, 3), "-0.01", "0", "Program contents"],
        ),
      );
      await assert.rejects(
        connection.execute(
          `INSERT INTO course_modules
            (course_id, name, description, theory_hours, practice_hours, contents, position)
           VALUES (?, ?, ?, ?, ?, ?, 2)`,
          [...curriculumValues.slice(0, 1), "Duplicate order", ...curriculumValues.slice(2)],
        ),
        (error) => error.code === "ER_DUP_ENTRY",
      );
      await assert.rejects(
        connection.execute(
          `INSERT INTO course_modules
            (course_id, name, description, theory_hours, practice_hours, contents, position)
           VALUES (?, ?, ?, ?, ?, ?, 3)`,
          ["9999999999999999999", ...curriculumValues.slice(1)],
        ),
        (error) =>
          error.code === "ER_NO_REFERENCED_ROW_2" || error.sqlState === "45000",
      );
      const [trainerResult] = await connection.execute(
        "INSERT INTO trainers (first_name, last_name) VALUES (?, ?)",
        ["Test", "Trainer"],
      );
      const [lateTrainerResult] = await connection.execute(
        "INSERT INTO trainers (first_name, last_name) VALUES (?, ?)",
        ["Test", "Late Trainer"],
      );
      const [studentResult] = await connection.execute(
        "INSERT INTO students (first_name, last_name) VALUES (?, ?)",
        ["Test", "Student One"],
      );
      const [secondStudentResult] = await connection.execute(
        "INSERT INTO students (first_name, last_name) VALUES (?, ?)",
        ["Test", "Student Two"],
      );
      const [thirdStudentResult] = await connection.execute(
        "INSERT INTO students (first_name, last_name) VALUES (?, ?)",
        ["Test", "Student Three"],
      );
      const [classResult] = await connection.execute(
        `INSERT INTO classes
          (course_id, name, starts_on, ends_on, capacity, status)
         VALUES (?, ?, '2026-01-01', '2028-01-01', 2, 'active')`,
        [courseResult.insertId, "Integration class one"],
      );
      const [secondClassResult] = await connection.execute(
        `INSERT INTO classes
          (course_id, name, starts_on, ends_on, capacity, status)
         VALUES (?, ?, '2026-01-01', '2028-01-01', 3, 'active')`,
        [courseResult.insertId, "Integration class two"],
      );
      const [cancelledClassResult] = await connection.execute(
        `INSERT INTO classes
          (course_id, name, starts_on, ends_on, capacity, status)
         VALUES (?, ?, '2026-01-01', '2028-01-01', 3, 'cancelled')`,
        [courseResult.insertId, "Integration cancelled class"],
      );
      const [completedClassResult] = await connection.execute(
        `INSERT INTO classes
          (course_id, name, starts_on, ends_on, capacity, status)
         VALUES (?, ?, '2026-01-01', '2028-01-01', 3, 'completed')`,
        [courseResult.insertId, "Integration completed class"],
      );

      await connection.execute(
        "INSERT INTO trainer_assignments (class_id, trainer_id) VALUES (?, ?), (?, ?)",
        [
          classResult.insertId,
          trainerResult.insertId,
          secondClassResult.insertId,
          trainerResult.insertId,
        ],
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO trainer_assignments (class_id, trainer_id) VALUES (?, ?)",
          [classResult.insertId, trainerResult.insertId],
        ),
        (error) => error.code === "ER_DUP_ENTRY",
      );
      const [enrollmentResult] = await connection.execute(
        "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
        [classResult.insertId, studentResult.insertId],
      );
      await connection.execute(
        "UPDATE enrollments SET status = 'confirmed' WHERE id = ?",
        [enrollmentResult.insertId],
      );

      await assert.rejects(
        connection.execute(
          "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
          [classResult.insertId, studentResult.insertId],
        ),
        (error) => error.code === "ER_DUP_ENTRY",
      );

      const [secondEnrollmentResult] = await connection.execute(
        "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
        [classResult.insertId, secondStudentResult.insertId],
      );
      await connection.execute(
        "UPDATE enrollments SET status = 'confirmed' WHERE id = ?",
        [secondEnrollmentResult.insertId],
      );
      const [thirdEnrollmentResult] = await connection.execute(
        "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
        [classResult.insertId, thirdStudentResult.insertId],
      );
      await assert.rejects(
        connection.execute(
          "UPDATE enrollments SET status = 'confirmed' WHERE id = ?",
          [thirdEnrollmentResult.insertId],
        ),
        (error) => error.sqlState === "45000",
      );

      const [classTwoEnrollmentResult] = await connection.execute(
        "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
        [secondClassResult.insertId, studentResult.insertId],
      );
      await connection.execute(
        "UPDATE enrollments SET status = 'confirmed' WHERE id = ?",
        [classTwoEnrollmentResult.insertId],
      );
      const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      startsAt.setUTCHours(9, 0, 0, 0);
      const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
      const [roomResult] = await connection.execute(
        "INSERT INTO rooms (name) VALUES (?)",
        [`Database integrity room ${Date.now()}`],
      );
      const [lessonResult] = await connection.execute(
        `INSERT INTO lessons
          (class_id, trainer_id, room_id, title, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          classResult.insertId,
          trainerResult.insertId,
          roomResult.insertId,
          "Integration lesson",
          startsAt,
          endsAt,
        ],
      );

      await assert.rejects(
        connection.execute(
          "INSERT INTO trainer_assignments (class_id, trainer_id, assigned_at) VALUES (?, ?, ?)",
          [
            secondClassResult.insertId,
            lateTrainerResult.insertId,
            new Date(Date.now() + 48 * 60 * 60 * 1000),
          ],
        ).then(() =>
          connection.execute(
            `INSERT INTO lessons
              (class_id, trainer_id, title, starts_at, ends_at)
             VALUES (?, ?, ?, ?, ?)`,
            [
              secondClassResult.insertId,
              lateTrainerResult.insertId,
              "Lesson before trainer assignment",
              startsAt,
              endsAt,
            ],
          ),
        ),
        (error) => error.sqlState === "45000",
      );

      await connection.execute(
        "INSERT INTO attendance (class_id, lesson_id, enrollment_id, status) VALUES (?, ?, ?, 'present')",
        [classResult.insertId, lessonResult.insertId, enrollmentResult.insertId],
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO attendance (class_id, lesson_id, enrollment_id, status) VALUES (?, ?, ?, 'present')",
          [classResult.insertId, lessonResult.insertId, enrollmentResult.insertId],
        ),
        (error) => error.code === "ER_DUP_ENTRY",
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO attendance (class_id, lesson_id, enrollment_id, status) VALUES (?, ?, ?, 'present')",
          [
            classResult.insertId,
            lessonResult.insertId,
            classTwoEnrollmentResult.insertId,
          ],
        ),
        (error) => error.code === "ER_NO_REFERENCED_ROW_2",
      );

      const [assessmentResult] = await connection.execute(
        "INSERT INTO assessments (class_id, title, max_score) VALUES (?, ?, 20.00)",
        [classResult.insertId, "Integration assessment"],
      );
      await connection.execute(
        "INSERT INTO results (class_id, assessment_id, enrollment_id, score) VALUES (?, ?, ?, 18.00)",
        [
          classResult.insertId,
          assessmentResult.insertId,
          enrollmentResult.insertId,
        ],
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO results (class_id, assessment_id, enrollment_id, score) VALUES (?, ?, ?, 19.00)",
          [
            classResult.insertId,
            assessmentResult.insertId,
            enrollmentResult.insertId,
          ],
        ),
        (error) => error.code === "ER_DUP_ENTRY",
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO results (class_id, assessment_id, enrollment_id, score) VALUES (?, ?, ?, 20.01)",
          [
            classResult.insertId,
            assessmentResult.insertId,
            enrollmentResult.insertId,
          ],
        ),
        (error) => error.sqlState === "45000",
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO results (class_id, assessment_id, enrollment_id, score) VALUES (?, ?, ?, 10.00)",
          [
            classResult.insertId,
            assessmentResult.insertId,
            classTwoEnrollmentResult.insertId,
          ],
        ),
        (error) => error.code === "ER_NO_REFERENCED_ROW_2",
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
          [cancelledClassResult.insertId, thirdStudentResult.insertId],
        ),
        (error) => error.sqlState === "45000",
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO assessments (class_id, title, max_score) VALUES (?, ?, 10.00)",
          [completedClassResult.insertId, "Assessment on completed class"],
        ),
        (error) => error.sqlState === "45000",
      );

      const [countRows] = await connection.execute(
        "SELECT enrolled_count FROM classes WHERE id = ?",
        [classResult.insertId],
      );
      assert.equal(countRows[0].enrolled_count, 2);

      await assert.rejects(
        connection.execute(
          "UPDATE assessments SET max_score = 17 WHERE id = ?",
          [assessmentResult.insertId],
        ),
        (error) => error.sqlState === "45000",
      );
    } finally {
      if (transactionStarted) {
        await connection.rollback();
      }
      connection.release();
    }
  },
);
