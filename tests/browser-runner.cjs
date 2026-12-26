"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// Run before creating a profile or replacing any screenshot output.
function checkedBrowser() {
  const chrome = process.env.CHROME_BIN ||
    (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "chromium");
  if (process.platform !== "darwin") return chrome;
  const advice = "Request approval to run the browser command outside the sandbox. Do not retry in the same environment.";
  if (process.env.CODEX_SANDBOX === "seatbelt") {
    throw new Error("Chrome cannot start in the macOS Codex sandbox. " + advice);
  }
  // Antigravity denied this exact stat even with --user-data-dir set to a temporary folder.
  if (path.basename(chrome) === "Google Chrome") {
    try {
      fs.statSync(path.join(os.homedir(), "Library/Application Support/Google/Chrome/Crashpad"));
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") {
        throw new Error("Chrome Crashpad access denied (" + error.code + "). " + advice);
      }
      if (error.code !== "ENOENT") throw error;
    }
  }
  return chrome;
}

function runBrowser(html, suite) {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log("Usage: node " + path.basename(process.argv[1]) + " [--en | --both]");
    return;
  }
  const chrome = checkedBrowser();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "folio-browser-"));
  try {
    const fixture = path.join(profile, "test.html");
    fs.writeFileSync(fixture, html);
    const args = [
      "--headless", "--disable-gpu", "--disable-extensions", "--disable-background-networking",
      "--no-first-run", "--no-default-browser-check", "--user-data-dir=" + profile,
      "--window-size=1280,900", "--virtual-time-budget=30000", "--dump-dom", pathToFileURL(fixture).href
    ];
    if (process.platform === "linux" && process.getuid?.() === 0) args.unshift("--no-sandbox");
    const run = spawnSync(chrome, args, { encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
    if (run.error || run.status !== 0) {
      throw new Error("Unable to run headless Chrome (" + (run.error?.message || run.signal || run.status) + ")\n" +
        (run.stderr || "").trim());
    }
    const outcome = run.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    if (!outcome) throw new Error("Browser did not report " + suite + " test results. " + run.stdout.slice(0, 500));
    const results = JSON.parse(outcome.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
    for (const name of results.passed) console.log("PASS " + name);
    if (results.error) throw new Error(results.error);
    if (results.errors?.length) throw new Error(results.errors.join("\n\n"));
  } finally {
    fs.rmSync(profile, { force: true, recursive: true });
  }
}

module.exports = { runBrowser, checkedBrowser };
