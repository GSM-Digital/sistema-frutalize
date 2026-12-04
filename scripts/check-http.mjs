// Protocol-only smoke checks. No browser or visual automation is used.
import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
const base = process.env.SMOKE_BASE_URL ?? "http://127.0.0.1:3026";
let ready = false;
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    const response = await fetch(`${base}/login`, {
      redirect: "manual",
      signal: AbortSignal.timeout(1000),
    });
    if (response.status === 200) {
      ready = true;
      break;
    }
  } catch {}
  await setTimeout(500);
}
assert.ok(ready, "The application did not become ready");
for (const path of [
  "/",
  "/dashboard",
  "/dashboard/lotes",
  "/dashboard/historico",
  "/dashboard/recebimentos/novo",
]) {
  const response = await fetch(base + path, { redirect: "manual" });
  assert.ok(
    [303, 307, 308].includes(response.status),
    `${path} must redirect before streaming`,
  );
  assert.ok(
    response.headers.get("location")?.includes("/login"),
    `${path} must require login`,
  );
  console.log(`PASS ${path}: requires login (${response.status})`);
}
const login = await fetch(`${base}/login`);
assert.equal(login.status, 200);
const contentSecurityPolicy =
  login.headers.get("content-security-policy") ?? "";
assert.match(contentSecurityPolicy, /frame-ancestors 'none'/);
assert.match(contentSecurityPolicy, /https:\/\/challenges\.cloudflare\.com/);
assert.equal(login.headers.get("x-frame-options"), "DENY");
assert.equal(login.headers.get("x-content-type-options"), "nosniff");
assert.equal(
  login.headers.get("referrer-policy"),
  "strict-origin-when-cross-origin",
);
assert.match(login.headers.get("permissions-policy") ?? "", /camera=\(self\)/);
console.log("PASS security headers: CSP and browser policies applied");
const html = await login.text();
assert.ok(html.includes("Bem-vindo de volta"));
assert.match(html, /<input[^>]*name="email"/);
assert.doesNotMatch(html, /<input[^>]*name="password"/);
assert.doesNotMatch(html, /<button[^>]*>Entrar no sistema<\/button>/);
assert.match(html, /href="\/esqueci-senha"/);
assert.doesNotMatch(html, /<p[^>]*>Gestão integrada<\/p>/);
assert.doesNotMatch(
  html,
  /<p[^>]*>Uso exclusivo de colaboradores autorizados\.<\/p>/,
);
console.log("PASS /login: email-first login form rendered");
const health = await fetch(`${base}/api/health`);
assert.ok([200, 503].includes(health.status));
assert.equal((await health.json()).app, "ok");
console.log(`PASS /api/health: application responds (${health.status})`);
assert.equal((await fetch(`${base}/favicon.ico`)).status, 200);
console.log("PASS /favicon.ico: public asset available");
