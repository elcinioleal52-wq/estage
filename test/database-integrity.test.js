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
        connectionLimit: 2,
        charset: "utf8mb4",
      })
    : undefined;

after(async () => {
  await pool?.end();
});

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

      await assert.rejects(
        connection.execute(
          "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
          [classResult.insertId, studentResult.insertId],
        ),
        (error) => error.code === "ER_DUP_ENTRY",
      );

      await connection.execute(
        "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
        [classResult.insertId, secondStudentResult.insertId],
      );
      await assert.rejects(
        connection.execute(
          "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
          [classResult.insertId, thirdStudentResult.insertId],
        ),
        (error) => error.sqlState === "45000",
      );

      const [classTwoEnrollmentResult] = await connection.execute(
        "INSERT INTO enrollments (class_id, student_id) VALUES (?, ?)",
        [secondClassResult.insertId, studentResult.insertId],
      );
      const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
      const [lessonResult] = await connection.execute(
        `INSERT INTO lessons
          (class_id, trainer_id, title, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          classResult.insertId,
          trainerResult.insertId,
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
