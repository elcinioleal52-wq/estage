import assert from "node:assert/strict";
import { test } from "node:test";
import { resourceModules } from "../src/modules/index.js";
import { createResourceRepository } from "../src/repositories/resource.repository.js";
import { createUserManagementRepository } from "../src/repositories/user-management.repository.js";

test("foreign-key resource lists return joined names for presentation", async () => {
  const relationalModules = resourceModules.filter(({ definition }) =>
    Object.keys(definition.fields).some((field) => field.endsWith("_id")),
  );
  assert.ok(relationalModules.length > 0);

  for (const { path, definition } of relationalModules) {
    assert.ok(definition.presentation?.fields?.length, `${path} has presentation fields`);
    assert.ok(definition.presentation?.joins?.length, `${path} has presentation joins`);

    const queries = [];
    const pool = {
      async execute(sql) {
        queries.push(sql);
        return sql.includes("COUNT(*)")
          ? [[{ total: 0 }], []]
          : [[], []];
      },
    };
    const repository = createResourceRepository(pool, definition);
    await repository.list({ limit: 25, offset: 0 });

    const listQuery = queries.find(
      (sql) => sql.includes("SELECT") && !sql.includes("information_schema.COLUMNS"),
    );
    for (const join of definition.presentation.joins) {
      assert.ok(listQuery.includes(join), `${path} joins ${join}`);
    }
    for (const presentationField of definition.presentation.fields) {
      const alias = presentationField.split(/\s+AS\s+/i).at(-1);
      assert.ok(listQuery.includes(`AS ${alias}`), `${path} selects ${alias}`);
    }
  }
});

test("relation-aware detail queries qualify keys and include presentation names", async () => {
  const { definition } = resourceModules.find(({ path }) => path === "attendance");
  let detailQuery = "";
  const pool = {
    async execute(sql) {
      detailQuery = sql;
      return [[{ id: "1", lesson_label: "Sessão · 23/11/2026 10:00" }], []];
    },
  };
  const repository = createResourceRepository(pool, definition);
  const record = await repository.get({ id: "1" });

  assert.match(detailQuery, /LEFT JOIN lessons/);
  assert.match(detailQuery, /`attendance`\.`id` = \?/);
  assert.equal(record.lesson_label, "Sessão · 23/11/2026 10:00");
});

test("active-only lists exclude inactive people and archived classes", async () => {
  for (const [path, expectedCondition] of [
    ["courses", "`courses`.`is_active` = ?"],
    ["trainers", "`trainers`.`is_active` = ?"],
    ["students", "`students`.`is_active` = ?"],
    ["classes", "`classes`.`is_archived` = 0"],
  ]) {
    const queries = [];
    const { definition } = resourceModules.find((module) => module.path === path);
    const repository = createResourceRepository({
      async execute(sql) {
        queries.push(sql);
        if (sql.includes("information_schema.COLUMNS")) {
          return [[
            { TABLE_NAME: "courses", COLUMN_NAME: "is_active" },
            { TABLE_NAME: "trainers", COLUMN_NAME: "is_active" },
            { TABLE_NAME: "students", COLUMN_NAME: "is_active" },
            { TABLE_NAME: "classes", COLUMN_NAME: "is_archived" },
          ], []];
        }
        return sql.includes("COUNT(*)")
          ? [[{ total: 0 }], []]
          : [[], []];
      },
    }, definition);

    await repository.list({ limit: 25, offset: 0, active_only: true });

    assert.ok(
      queries
        .filter((query) => !query.includes("information_schema.COLUMNS"))
        .every((query) => query.includes(expectedCondition)),
      `${path} applies its active-state filter to both list and count queries`,
    );
  }
});

test("active-only lists remain usable before migration 009", async () => {
  for (const path of ["courses", "trainers", "students", "classes"]) {
    const queries = [];
    const { definition } = resourceModules.find((module) => module.path === path);
    const repository = createResourceRepository({
      async execute(sql) {
        queries.push(sql);
        if (sql.includes("information_schema.COLUMNS")) return [[], []];
        return sql.includes("COUNT(*)")
          ? [[{ total: 0 }], []]
          : [[], []];
      },
    }, definition);

    await repository.list({ limit: 25, offset: 0, active_only: true });

    assert.ok(
      queries.every((query) => !/\\.is_active|\\.is_archived/.test(query)),
      `${path} does not query lifecycle columns absent before migration 009`,
    );
    if (path === "classes") {
      assert.ok(
        queries
          .filter((query) => !query.includes("information_schema.COLUMNS"))
          .every((query) => /status` IN \('planned', 'active'\)/.test(query)),
      );
    }
  }
});

test("lifecycle fields have safe presentation defaults before migration 009", async () => {
  for (const [path, fallback] of [
    ["courses", "1 AS is_active"],
    ["trainers", "1 AS is_active"],
    ["students", "1 AS is_active"],
    ["classes", "0 AS is_archived"],
  ]) {
    const queries = [];
    const { definition } = resourceModules.find((module) => module.path === path);
    const repository = createResourceRepository({
      async execute(sql) {
        if (sql.includes("information_schema.COLUMNS")) return [[], []];
        queries.push(sql);
        if (sql.includes("COUNT(*)")) return [[{ total: 0 }], []];
        return [[{ lifecycle_supported: 0 }], []];
      },
    }, definition);

    await repository.list({ limit: 25, offset: 0 });
    await repository.get({ id: "1" });

    const resourceQueries = queries.filter(
      (sql) => sql.includes("SELECT") &&
        !sql.includes("information_schema.COLUMNS") &&
        !sql.includes("COUNT(*)"),
    );
    assert.equal(resourceQueries.length, 2, `${path} list and detail queries run`);
    assert.ok(resourceQueries.every((sql) => sql.includes(fallback)), `${path} has a safe state value`);
    assert.ok(resourceQueries.every((sql) => sql.includes("0 AS lifecycle_supported")));
  }
});

test("user listings expose a trainer name alongside the internal relation key", async () => {
  const queries = [];
  const pool = {
    async execute(sql) {
      queries.push(sql);
      return sql.includes("COUNT(*)")
        ? [[{ total: 0 }], []]
        : [[{ id: "5", trainer_id: "9", trainer_name: "Ana Silva" }], []];
    },
  };
  const repository = createUserManagementRepository(pool);
  const result = await repository.list({ limit: 25, offset: 0 });

  assert.ok(queries[0].includes("CONCAT_WS(' ', t.first_name, t.last_name) AS trainer_name"));
  assert.equal(result.data[0].trainer_name, "Ana Silva");
  assert.equal(result.data[0].trainer_id, "9");
});
