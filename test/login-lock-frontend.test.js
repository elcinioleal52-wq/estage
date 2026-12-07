import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
const styles = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");

test("login lock dialog is accessible and cannot close before server confirmation", () => {
  assert.match(app, /Acesso temporariamente bloqueado/);
  assert.match(app, /setAttribute\("aria-labelledby", "login-lock-title"\)/);
  assert.match(app, /setAttribute\("aria-describedby", "login-lock-message"\)/);
  assert.match(app, /returnButton\.disabled = true/);
  assert.match(app, /function preventLockedClose\(event\) \{\s*event\.preventDefault\(\);/);
  assert.doesNotMatch(app, /removeEventListener\("cancel", preventLockedClose\)/);
  assert.match(app, /event\.target === dialog && state\.loginBlocked/);
  assert.match(app, /if \(returnButton\.disabled\) return/);
  assert.match(app, /submitButton\.textContent = "Entrar na plataforma"/);
});

test("countdown reaches zero by consulting the backend and remains locked offline", () => {
  assert.match(app, /if \(remaining <= 0\)[\s\S]*confirmUnlock\(\)/);
  assert.match(app, /api\.request\("\/auth\/login-status"/);
  assert.match(app, /if \(latestStatus\.locked\)[\s\S]*updateLockStatus\(latestStatus\)/);
  assert.match(app, /O servidor confirmou o fim do bloqueio/);
  assert.match(app, /Não foi possível confirmar o desbloqueio/);
  assert.match(app, /window\.setTimeout\(\(\) => void confirmUnlock\(\), 5000\)/);
});

test("refresh can restore the lock prompt using only a server-verified identity hint", () => {
  assert.match(app, /sessionStorage\.getItem\(loginLockEmailKey\)/);
  assert.match(app, /if \(savedEmail\) void checkLoginLock\(savedEmail\)/);
  assert.match(app, /if \(!email \|\| state\.loginLockDialog \|\| state\.loginBlocked\) return/);
  assert.match(app, /if \(status\.locked\) await showLoginLockDialog\(email, status\)/);
});

test("login lock dialog has a responsive high-contrast progress treatment", () => {
  assert.match(styles, /\.login-lock-dialog::backdrop/);
  assert.match(styles, /\.login-lock-card progress/);
  assert.match(styles, /\.login-lock-clock output/);
  assert.match(styles, /\.login-lock-card button:focus-visible/);
});