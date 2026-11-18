import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import session from "express-session";
import { createApp } from "../src/app.js";

let server;
let baseUrl;
const app = createApp({
  pool: undefined,
  sessionStore: new session.MemoryStore(),
  sessionSecret: "test-session-secret-with-at-least-32-bytes",
  nodeEnv: "test",
});

before(async () => {
  server = app.listen(0);
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("GET /api/health returns the API health status", async () => {
  const response = await fetch(`${baseUrl}/api/health`);

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /application\/json/);
  assert.deepEqual(await response.json(), {
    status: "ok",
    service: "gestao-cursos-formacoes-api",
  });
});

test("unknown API routes return a JSON 404", async () => {
  const response = await fetch(`${baseUrl}/api/unknown`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: {
      code: "NOT_FOUND",
      message: "The requested resource was not found.",
    },
  });
});

test("malformed JSON receives a safe centralized 400 response", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid",
  });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: {
      code: "INVALID_JSON",
      message: "The request body must contain valid JSON.",
    },
  });
});

test("Express serves the frontend entry point and JavaScript asset", async () => {
  const [htmlResponse, scriptResponse] = await Promise.all([
    fetch(`${baseUrl}/`),
    fetch(`${baseUrl}/app.js`),
  ]);
  assert.equal(htmlResponse.status, 200);
  assert.match(await htmlResponse.text(), /<html lang="pt-PT">/);
  assert.equal(scriptResponse.status, 200);
  assert.match(scriptResponse.headers.get("content-type"), /javascript/);
});
