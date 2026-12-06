import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import express from "express";
import { test } from "node:test";
import { createResourceModule } from "../src/routes/resource.routes.js";
import { createResourceService } from "../src/services/resource.service.js";
import { dateInTimeZone } from "../src/utils/date.js";
import { errorHandler } from "../src/middlewares/error-handler.js";
import classDefinition from "../src/modules/classes/index.js";

const appSource = await readFile(new URL("../public/app.js", import.meta.url), "utf8");

function shiftDate(dateText, days) {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function validClassDates(startsOn, endsOn) {
  return {
    course_id: "8",
    name: "Date validation class",
    starts_on: startsOn,
    ends_on: endsOn,
    capacity: 12,
  };
}

function createServiceFixture(now, currentClass = null) {
  const writes = [];
  const pool = {
    async execute(sql, values = []) {
      if (sql.includes("information_schema.COLUMNS")) return [[], []];
      if (sql.startsWith("INSERT INTO `classes`")) {
        writes.push({ sql, values });
        return [{ insertId: "51", affectedRows: 1 }, []];
      }
      if (sql.startsWith("UPDATE `classes`")) {
        writes.push({ sql, values });
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes("FROM `classes`")) {
        return [currentClass ? [currentClass] : [{
          id: "51",
          course_id: "8",
          name: "Date validation class",
          starts_on: "2026-03-11",
          ends_on: "2026-03-11",
          capacity: 12,
        }], []];
      }
      throw new Error(`Unexpected SQL in class date test: ${sql}`);
    },
  };
  return {
    writes,
    service: createResourceService(pool, classDefinition, { now: () => now }),
  };
}

test("class creation uses the Luanda civil date and accepts today or future dates", async (t) => {
  const now = new Date("2026-03-10T23:00:00.000Z");
  const today = dateInTimeZone(now, "Africa/Luanda");
  const tomorrow = shiftDate(today, 1);

  await t.test("start yesterday is rejected", async () => {
    const fixture = createServiceFixture(now);
    await assert.rejects(
      fixture.service.create(validClassDates(shiftDate(today, -1), today), { role: "admin" }),
      (error) => error.status === 400 &&
        error.code === "VALIDATION_ERROR" &&
        error.details.some((detail) => detail.path === "starts_on"),
    );
    assert.deepEqual(fixture.writes, []);
  });

  await t.test("start today is accepted", async () => {
    const fixture = createServiceFixture(now);
    await fixture.service.create(validClassDates(today, today), { role: "admin" });
    assert.equal(fixture.writes.length, 1);
  });

  await t.test("start tomorrow is accepted", async () => {
    const fixture = createServiceFixture(now);
    await fixture.service.create(validClassDates(tomorrow, tomorrow), { role: "admin" });
    assert.equal(fixture.writes.length, 1);
  });

  await t.test("end yesterday is rejected", async () => {
    const fixture = createServiceFixture(now);
    await assert.rejects(
      fixture.service.create(validClassDates(today, shiftDate(today, -1)), { role: "admin" }),
      (error) => error.status === 400 &&
        error.code === "VALIDATION_ERROR" &&
        error.details.some((detail) => detail.path === "ends_on"),
    );
    assert.deepEqual(fixture.writes, []);
  });

  await t.test("end today with start today is accepted", async () => {
    const fixture = createServiceFixture(now);
    await fixture.service.create(validClassDates(today, today), { role: "admin" });
    assert.equal(fixture.writes.length, 1);
  });

  await t.test("end before start is rejected", async () => {
    const fixture = createServiceFixture(now);
    await assert.rejects(
      fixture.service.create(validClassDates(tomorrow, today), { role: "admin" }),
      (error) => error.status === 400 &&
        error.code === "VALIDATION_ERROR" &&
        error.details.some((detail) => detail.path === "ends_on"),
    );
    assert.deepEqual(fixture.writes, []);
  });

  await t.test("a valid date range is accepted", async () => {
    const fixture = createServiceFixture(now);
    await fixture.service.create(validClassDates(today, tomorrow), { role: "admin" });
    assert.equal(fixture.writes.length, 1);
  });
});

test("Luanda date changes at its midnight, not UTC midnight", () => {
  assert.equal(dateInTimeZone(new Date("2026-03-10T22:59:59.000Z"), "Africa/Luanda"), "2026-03-10");
  assert.equal(dateInTimeZone(new Date("2026-03-10T23:00:00.000Z"), "Africa/Luanda"), "2026-03-11");
});

test("historical dates remain editable for existing classes", async () => {
  const now = new Date("2026-03-10T23:00:00.000Z");
  const currentClass = {
    id: "31",
    course_id: "8",
    name: "Existing class",
    starts_on: "2025-01-01",
    ends_on: "2025-01-10",
    capacity: 12,
  };
  const fixture = createServiceFixture(now, currentClass);

  await fixture.service.update(
    { id: "31" },
    { starts_on: "2025-01-02", ends_on: "2025-01-11" },
    { role: "admin" },
  );

  assert.equal(fixture.writes.length, 1);
  assert.match(fixture.writes[0].sql, /UPDATE `classes`/);
});

test("class updates reject an inverted date range without applying creation past-date rules", async () => {
  const now = new Date("2026-03-10T23:00:00.000Z");
  const currentClass = {
    id: "31",
    course_id: "8",
    name: "Existing class",
    starts_on: "2025-01-01",
    ends_on: "2025-01-10",
    capacity: 12,
  };
  const fixture = createServiceFixture(now, currentClass);

  await assert.rejects(
    fixture.service.update(
      { id: "31" },
      { starts_on: "2025-01-11" },
      { role: "admin" },
    ),
    (error) => error.status === 400 &&
      error.code === "VALIDATION_ERROR" &&
      error.details.some((detail) => detail.path === "ends_on"),
  );
  assert.deepEqual(fixture.writes, []);
});

test("direct POST to the classes API rejects the admin and does not reach repository insertion", async () => {
  const today = dateInTimeZone(new Date(), "Africa/Luanda");
  const yesterday = shiftDate(today, -1);
  const writes = [];
  const pool = {
    async execute(sql) {
      if (sql.includes("FROM users WHERE id = ?")) {
        return [[{
          id: "7",
          email: "admin@example.invalid",
          role: "admin",
          trainer_id: null,
          auth_version: 1,
          is_active: 1,
        }], []];
      }
      if (sql.startsWith("INSERT")) writes.push(sql);
      throw new Error(`Unexpected SQL in direct API date test: ${sql}`);
    },
  };
  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => {
    request.session = { user: { id: "7", role: "admin", authVersion: 1 } };
    next();
  });
  app.use("/api/classes", createResourceModule(pool, classDefinition).router);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/classes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(validClassDates(yesterday, today)),
    });
    const payload = await response.json();
    assert.equal(response.status, 403);
    assert.equal(payload.error.code, "FORBIDDEN");
    assert.deepEqual(writes, []);
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
});

test("class date form sets creation minimums and renders field-level date messages", () => {
  assert.match(appSource, /startInput\.min = today/);
  assert.match(appSource, /endInput\.min = creating/);
  assert.match(appSource, /data-date-error="\$\{field\.name\}"/);
  assert.match(appSource, /updateClassDateValidation\(dialog, !existing\)/);
});