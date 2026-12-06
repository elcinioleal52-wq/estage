import assert from "node:assert/strict";
import { after, test } from "node:test";
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { createApp } from "../src/app.js";
import { createDatabasePool } from "../src/database/pool.js";
import { MySqlSessionStore } from "../src/database/mysql-session-store.js";
import { createWaitlistService } from "../src/services/waitlist.service.js";

const configured = [
  process.env.TEST_DB_HOST,
  process.env.TEST_DB_NAME,
  process.env.TEST_DB_USER,
].every((value) => value !== undefined && value !== "");
const sameDatabase = process.env.TEST_DB_NAME?.toLowerCase() === process.env.DB_NAME?.toLowerCase();
const skipReason = sameDatabase
  ? "TEST_DB_NAME must identify a database separate from DB_NAME."
  : !configured
    ? "Configure TEST_DB_* for waiting-list integration tests against a dedicated migrated database."
    : process.env.TEST_DB_EPHEMERAL !== "true"
      ? "Set TEST_DB_EPHEMERAL=true only for a disposable database."
      : false;

const pool = configured && !sameDatabase
  ? createDatabasePool({
      host: process.env.TEST_DB_HOST,
      port: Number.parseInt(process.env.TEST_DB_PORT ?? "3306", 10),
      name: process.env.TEST_DB_NAME,
      user: process.env.TEST_DB_USER,
      password: process.env.TEST_DB_PASSWORD,
      connectionLimit: 8,
    })
  : undefined;

after(async () => pool?.end());

test("waitlist enforces FIFO, one reservation, rejection promotion, history, and safe concurrent confirmation", { skip: skipReason }, async () => {
  const suffix = randomUUID();
  let email = `waitlist-${suffix}@example.invalid`;
  let operatorPassword = `waitlist-password-${suffix}`;
  const studentIds = [];
  const classIds = [];
  let courseId;
  let userId;
  let ownsOperatorAccount = false;
  let trainerId;
  let trainerUserId;
  let server;
  const waitlist = createWaitlistService(pool);

  try {
    const [course] = await pool.execute("INSERT INTO courses (name) VALUES (?)", [`Waitlist ${suffix}`]);
    courseId = course.insertId;
    const [[existingOperator]] = await pool.execute(
      "SELECT id, email FROM users WHERE role = 'institution_staff' LIMIT 1",
    );
    if (existingOperator) {
      assert.equal(existingOperator.email, "integration-crud-operator@example.invalid");
      email = existingOperator.email;
      operatorPassword = "integration-crud-operator-password";
      userId = existingOperator.id;
    } else {
      const [user] = await pool.execute(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'institution_staff')",
        [email, await bcrypt.hash(operatorPassword, 4)],
      );
      userId = user.insertId;
      ownsOperatorAccount = true;
    }
    const actor = { id: String(userId), role: "institution_staff" };
    const [students] = await pool.query(
      "INSERT INTO students (first_name, last_name) VALUES ('Incumbent', ?), ('First', ?), ('Second', ?), ('Concurrent incumbent', ?), ('Waitlisted', ?), ('Direct', ?)",
      [suffix, suffix, suffix, suffix, suffix, suffix],
    );
    const firstStudent = students.insertId;
    studentIds.push(firstStudent, firstStudent + 1, firstStudent + 2, firstStudent + 3, firstStudent + 4, firstStudent + 5);

    const [classOne] = await pool.execute(
      `INSERT INTO classes (course_id, name, starts_on, ends_on, capacity, status)
       VALUES (?, ?, '2026-01-01', '2027-01-01', 1, 'active')`,
      [courseId, `FIFO ${suffix}`],
    );
    classIds.push(classOne.insertId);
    const [incumbent] = await pool.execute(
      "INSERT INTO enrollments (class_id, student_id, status) VALUES (?, ?, 'pending')",
      [classOne.insertId, studentIds[0]],
    );
    await pool.execute("UPDATE enrollments SET status = 'confirmed' WHERE id = ?", [incumbent.insertId]);
    const first = await waitlist.enter(String(classOne.insertId), String(studentIds[1]), actor);
    const second = await waitlist.enter(String(classOne.insertId), String(studentIds[2]), actor);

    const [trainer] = await pool.execute(
      "INSERT INTO trainers (first_name, last_name) VALUES ('Waitlist', 'Trainer')",
    );
    trainerId = trainer.insertId;
    const trainerEmail = `waitlist-trainer-${suffix}@example.invalid`;
    const trainerPassword = `trainer-password-${suffix}`;
    const [trainerUser] = await pool.execute(
      "INSERT INTO users (email, password_hash, role, trainer_id) VALUES (?, ?, 'trainer', ?)",
      [trainerEmail, await bcrypt.hash(trainerPassword, 4), trainerId],
    );
    trainerUserId = trainerUser.insertId;
    const app = createApp({
      pool,
      sessionStore: new MySqlSessionStore(pool),
      sessionSecret: `waitlist-integration-${suffix}-session-secret`,
      nodeEnv: "test",
      trustedProxyHops: 0,
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const loginAs = async (accountEmail, password) => {
      const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf`);
      assert.equal(csrfResponse.status, 200);
      const csrf = await csrfResponse.json();
      const csrfCookie = csrfResponse.headers.getSetCookie().at(-1).split(";")[0];
      const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: {
          cookie: csrfCookie,
          "content-type": "application/json",
          "x-csrf-token": csrf.csrfToken,
        },
        body: JSON.stringify({ email: accountEmail, password }),
      });
      assert.equal(loginResponse.status, 200);
      return {
        cookie: loginResponse.headers.getSetCookie().at(-1).split(";")[0],
        csrfToken: (await loginResponse.json()).csrfToken,
      };
    };
    const operatorAuth = await loginAs(email, operatorPassword);
    const listPath = `/api/academic/classes/${classOne.insertId}/waitlist`;
    assert.equal((await fetch(`${baseUrl}${listPath}`)).status, 401);
    const operatorList = await fetch(`${baseUrl}${listPath}`, {
      headers: { cookie: operatorAuth.cookie },
    });
    assert.equal(operatorList.status, 200);
    assert.equal((await operatorList.json()).data.length, 2);
    const duplicate = await fetch(`${baseUrl}${listPath}`, {
      method: "POST",
      headers: {
        cookie: operatorAuth.cookie,
        "content-type": "application/json",
        "x-csrf-token": operatorAuth.csrfToken,
      },
      body: JSON.stringify({ student_id: String(studentIds[1]) }),
    });
    assert.equal(duplicate.status, 409);
    const trainerAuth = await loginAs(trainerEmail, trainerPassword);
    assert.equal((await fetch(`${baseUrl}${listPath}`, {
      headers: { cookie: trainerAuth.cookie },
    })).status, 403);
    await assert.rejects(
      waitlist.enter(String(classOne.insertId), String(studentIds[1]), actor),
      (error) => error.code === "WAITLIST_DUPLICATE",
    );

    await pool.execute("UPDATE enrollments SET status = 'cancelled' WHERE id = ?", [incumbent.insertId]);
    let [entries] = await pool.execute(
      "SELECT id, status FROM waitlist_entries WHERE class_id = ? ORDER BY entered_at, id",
      [classOne.insertId],
    );
    assert.deepEqual(entries.map((entry) => entry.status), ["offered", "waiting"]);
    let [[counts]] = await pool.execute(
      "SELECT enrolled_count, reserved_waitlist_count FROM classes WHERE id = ?",
      [classOne.insertId],
    );
    assert.equal(Number(counts.enrolled_count), 0);
    assert.equal(Number(counts.reserved_waitlist_count), 1);
    const [[notice]] = await pool.execute(
      "SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND type = 'waitlist_offer'",
      [userId],
    );
    assert.equal(Number(notice.total), 1);

    await waitlist.reject(String(entries[0].id), "Oferta recusada", actor);
    [entries] = await pool.execute(
      "SELECT id, status FROM waitlist_entries WHERE class_id = ? ORDER BY entered_at, id",
      [classOne.insertId],
    );
    assert.deepEqual(entries.map((entry) => entry.status), ["rejected", "offered"]);
    await waitlist.accept(String(entries[1].id), undefined, actor);
    [[counts]] = await pool.execute(
      "SELECT enrolled_count, reserved_waitlist_count FROM classes WHERE id = ?",
      [classOne.insertId],
    );
    assert.equal(Number(counts.enrolled_count), 1);
    assert.equal(Number(counts.reserved_waitlist_count), 0);
    const [[history]] = await pool.execute(
      "SELECT GROUP_CONCAT(new_status ORDER BY id) AS states FROM waitlist_history WHERE entry_id IN (SELECT id FROM waitlist_entries WHERE class_id = ?)",
      [classOne.insertId],
    );
    assert.equal(history.states, "waiting,waiting,offered,rejected,offered,accepted");

    const [classTwo] = await pool.execute(
      `INSERT INTO classes (course_id, name, starts_on, ends_on, capacity, status)
       VALUES (?, ?, '2026-01-01', '2027-01-01', 1, 'active')`,
      [courseId, `Concurrent ${suffix}`],
    );
    classIds.push(classTwo.insertId);
    const [secondIncumbent] = await pool.execute(
      "INSERT INTO enrollments (class_id, student_id, status) VALUES (?, ?, 'pending')",
      [classTwo.insertId, studentIds[3]],
    );
    await pool.execute("UPDATE enrollments SET status = 'confirmed' WHERE id = ?", [secondIncumbent.insertId]);
    const [directEnrollment] = await pool.execute(
      "INSERT INTO enrollments (class_id, student_id, status) VALUES (?, ?, 'pending')",
      [classTwo.insertId, studentIds[5]],
    );
    const offered = await waitlist.enter(String(classTwo.insertId), String(studentIds[4]), actor);
    await pool.execute("UPDATE enrollments SET status = 'cancelled' WHERE id = ?", [secondIncumbent.insertId]);

    const race = await Promise.allSettled([
      waitlist.accept(offered.id, undefined, actor),
      pool.execute("UPDATE enrollments SET status = 'confirmed' WHERE id = ?", [directEnrollment.insertId]),
    ]);
    assert.equal(race[0].status, "fulfilled");
    const [[finalCounts]] = await pool.execute(
      `SELECT c.enrolled_count, c.reserved_waitlist_count,
        SUM(e.status = 'confirmed') AS confirmed_count
       FROM classes c JOIN enrollments e ON e.class_id = c.id
       WHERE c.id = ? GROUP BY c.id`,
      [classTwo.insertId],
    );
    assert.equal(Number(finalCounts.enrolled_count), 1);
    assert.equal(Number(finalCounts.confirmed_count), 1);
    assert.equal(Number(finalCounts.reserved_waitlist_count), 0);
    if (race[1].status === "fulfilled") {
      assert.fail("A direct confirmation must not consume the reserved waitlist place.");
    }
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    for (const classId of classIds) {
      await pool.execute("DELETE h FROM waitlist_history h JOIN waitlist_entries w ON w.id = h.entry_id WHERE w.class_id = ?", [classId]);
      await pool.execute("DELETE FROM waitlist_entries WHERE class_id = ?", [classId]);
    }
    if (classIds.length) {
      const placeholders = classIds.map(() => "?").join(",");
      await pool.query(`DELETE FROM student_academic_records WHERE enrollment_id IN (SELECT id FROM enrollments WHERE class_id IN (${placeholders}))`, classIds);
      await pool.query(`DELETE FROM enrollments WHERE class_id IN (${placeholders})`, classIds);
      await pool.query(`DELETE FROM classes WHERE id IN (${classIds.map(() => "?").join(",")})`, classIds);
    }
    if (studentIds.length) {
      await pool.query(`DELETE FROM students WHERE id IN (${studentIds.map(() => "?").join(",")})`, studentIds);
    }
    if (userId) {
      await pool.execute(
        "DELETE FROM notifications WHERE user_id = ? AND type = 'waitlist_offer' AND message = 'Existe uma vaga reservada para o próximo candidato da lista de espera.'",
        [userId],
      );
      if (ownsOperatorAccount) await pool.execute("DELETE FROM users WHERE id = ?", [userId]);
    }
    if (trainerUserId) await pool.execute("DELETE FROM users WHERE id = ?", [trainerUserId]);
    if (trainerId) await pool.execute("DELETE FROM trainers WHERE id = ?", [trainerId]);
    if (courseId) await pool.execute("DELETE FROM courses WHERE id = ?", [courseId]);
  }
});
