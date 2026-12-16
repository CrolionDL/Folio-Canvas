"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

function probe(...args) {
  // Never launch a real browser, even if the guard regresses.
  return spawnSync(process.execPath, ["-e", 'require("./browser-runner.cjs").runBrowser("", "probe")', "probe.cjs", ...args], {
    cwd: __dirname,
    encoding: "utf8",
    env: { ...process.env, CODEX_SANDBOX: "seatbelt", CHROME_BIN: path.join(__dirname, "missing-chrome") },
  });
}

test("browser help exits without launching Chrome", () => {
  const result = probe("--help");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: node probe\.cjs/);
});

test("macOS Seatbelt blocks Chrome before launch", { skip: process.platform !== "darwin" }, () => {
  const result = probe();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Chrome cannot start in the macOS Codex sandbox/);
  assert.doesNotMatch(result.stderr, /ENOENT/);
});

test("macOS Chrome preflight detects denied Crashpad access without launching Chrome", { skip: process.platform !== "darwin" }, (t) => {
  const fs = require("node:fs");
  const { checkedBrowser } = require("./browser-runner.cjs");
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = { ...saved, CHROME_BIN: "/mock/Google Chrome", CODEX_SANDBOX: "" };
  let code;
  const stat = t.mock.method(fs, "statSync", (file) => {
    assert.ok(file.endsWith("/Library/Application Support/Google/Chrome/Crashpad"));
    if (code) throw Object.assign(new Error(code), { code });
  });
  assert.equal(checkedBrowser(), "/mock/Google Chrome");
  code = "ENOENT";
  assert.equal(checkedBrowser(), "/mock/Google Chrome");
  for (code of ["EPERM", "EACCES"]) assert.throws(checkedBrowser, /Crashpad access denied/);
  process.env.CHROME_BIN = "/mock/chromium";
  assert.equal(checkedBrowser(), "/mock/chromium");
  assert.equal(stat.mock.callCount(), 4);
});
