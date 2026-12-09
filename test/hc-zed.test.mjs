import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  extractAddress,
  normalizeFolder,
  parseLaunchCommand,
  resolveSpaceId,
} from "../bin/hc-zed.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "hc-zed.mjs");

test("parseLaunchCommand resolves built-in modes, passthrough, and env overrides", () => {
  assert.deepEqual(parseLaunchCommand([]), { action: "menu" });
  assert.deepEqual(parseLaunchCommand(["--help"]), { action: "help" });
  assert.deepEqual(parseLaunchCommand(["codex", "-m", "o3"], { CODEX_BIN: "/opt/codex" }), {
    action: "run",
    command: ["/opt/codex", "--no-daemon", "--yolo", "-m", "o3"],
  });
  assert.deepEqual(parseLaunchCommand(["agy", "-c"], { AGY_BIN: "/opt/agy" }), {
    action: "run",
    command: ["/opt/agy", "--dangerously-skip-permissions", "-c"],
  });
  assert.deepEqual(parseLaunchCommand(["shell"]), { action: "run", command: [] });
  assert.deepEqual(parseLaunchCommand(["attach", "t7"]), {
    action: "attach",
    attachArgs: ["t7"],
  });
  assert.deepEqual(parseLaunchCommand(["--", "claude", "--resume"]), {
    action: "run",
    command: ["claude", "--resume"],
  });
});

test("resolveSpaceId reuses existing Herdr space IDs and falls back to deterministic IDs", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hc-zed-test-"));
  try {
    const docsPath = path.join(tmpDir, "docs.json");
    fs.writeFileSync(
      docsPath,
      JSON.stringify({
        "herdr-app": {
          value: {
            spaces: [
              { id: "sp-existing-unix", folder: "/data/workspace/TheForest/" },
              { id: "sp-existing-win", folder: "D:\\Workspace\\TheForest\\" },
            ],
          },
        },
      }),
      "utf8",
    );

    assert.equal(
      resolveSpaceId("/data/workspace/TheForest", {
        platform: "linux",
        realpath: false,
        docsPaths: [docsPath],
      }),
      "sp-existing-unix",
    );

    assert.equal(
      resolveSpaceId("d:/workspace/theforest", {
        platform: "win32",
        realpath: false,
        docsPaths: [docsPath],
      }),
      "sp-existing-win",
    );

    const fallbackA = resolveSpaceId("/data/workspace/other-repo/", {
      platform: "linux",
      realpath: false,
      docsPaths: [docsPath],
    });
    const fallbackB = resolveSpaceId("/data/workspace/other-repo", {
      platform: "linux",
      realpath: false,
      docsPaths: [docsPath],
    });
    assert.match(fallbackA, /^zed-[0-9a-f]{12}$/);
    assert.equal(fallbackA, fallbackB);
    assert.equal(
      normalizeFolder("C:\\Users\\Demo\\", { platform: "win32", realpath: false }),
      "c:\\users\\demo",
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("extractAddress parses JSON output and noisy output", () => {
  assert.equal(extractAddress('{"address":"t19","state":"live"}'), "t19");
  assert.equal(extractAddress('warning: something\n{"address":"t2a"}\n'), "t2a");
  assert.equal(extractAddress(""), null);
});

test("hc-zed CLI launches via hc run with herdr.space label and attaches", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hc-zed-cli-"));
  try {
    const projectDir = path.join(tmpDir, "demo-project");
    fs.mkdirSync(projectDir);
    const docsPath = path.join(tmpDir, "docs.json");
    fs.writeFileSync(
      docsPath,
      JSON.stringify({
        "herdr-app": { value: { spaces: [{ id: "sp-demo-123", folder: projectDir }] } },
      }),
      "utf8",
    );

    const logFile = path.join(tmpDir, "hc-calls.jsonl");
    const mockScript = path.join(tmpDir, "mock-hc.mjs");
    fs.writeFileSync(
      mockScript,
      `#!/usr/bin/env node
import fs from "node:fs";
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + "\\n");
if (process.argv[2] === "run") {
  process.stdout.write(JSON.stringify({ address: "t99", state: "live" }) + "\\n");
}
`,
      { mode: 0o755 },
    );
    let mockBin = mockScript;
    if (process.platform === "win32") {
      mockBin = path.join(tmpDir, "mock-hc.cmd");
      fs.writeFileSync(mockBin, `@echo off\r\n"${process.execPath}" "${mockScript}" %*\r\n`, "utf8");
    }

    const env = {
      ...process.env,
      HC_BIN: mockBin,
      HERDR_DOCS_PATH: docsPath,
    };
    delete env.HC_TERMINAL_ID;

    const result = spawnSync(process.execPath, [CLI_PATH, "codex"], {
      cwd: projectDir,
      env,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);

    const calls = fs
      .readFileSync(logFile, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], [
      "run",
      "--bg",
      "--keep",
      "--no-parent",
      "--no-notify",
      "--cwd",
      fs.realpathSync(projectDir),
      "--label",
      "herdr.space=sp-demo-123",
      "--json",
      "--",
      "codex",
      "--no-daemon",
      "--yolo",
    ]);
    assert.deepEqual(calls[1], ["attach", "t99"]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});