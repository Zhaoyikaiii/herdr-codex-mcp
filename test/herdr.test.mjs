import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { connect } from "./client.mjs";

test("a Codex worker inherits the real Herdr parent through MCP", { timeout: 110_000 }, async (testContext) => {
  const parent = process.env.HC_TERMINAL_ID;
  assert.ok(parent, "Run npm run test:herdr in a Herdr terminal on the development machine");
  const hc = process.env.HC_BIN || "hc";
  const client = await connect(testContext);
  const name = "sidebar-test-" + randomUUID().slice(0, 12);

  function terminals() {
    const output = execFileSync(hc, ["ls", "--all", "--json", "--label", "herdr-codex-mcp=1"]);
    return JSON.parse(output).terminals;
  }

  async function call(tool, args) {
    const result = await client.call(tool, args);
    assert.ok(!result.isError, result.isError ? result.content[0].text : undefined);
    return result.content[0].text;
  }

  try {
    const started = await call("herdr_codex_start", {
      name, cwd: process.env.HERDR_TEST_CWD || process.cwd(), sandbox: "read-only", prompt: "/status",
    });
    const worker = terminals().find((terminal) => terminal.name === name);
    assert.ok(worker);
    assert.ok(started.split("\n").includes("parent: " + parent));
    const target = worker.address;
    const snapshot = await call("herdr_codex_read", { target, lines: 0 });
    const info = JSON.parse(snapshot.split("\n")[0]);
    assert.equal(info.parent, parent);
    assert.equal(info.state, "live");
    assert.equal(info.status.app, "codex");

    await call("herdr_codex_wait", { target, timeout: 2, lines: 0 });
    await call("herdr_codex_send", { target, prompt: "/status", wait: false });
    await call("herdr_codex_stop", { target, remove: false });
    assert.equal(terminals().find((terminal) => terminal.address === target)?.state, "finished");
    await call("herdr_codex_stop", { target });
    assert.ok(!terminals().some((terminal) => terminal.address === target));
  } finally {
    const worker = terminals().find((terminal) => terminal.name === name);
    if (worker?.state === "live") execFileSync(hc, ["kill", worker.address]);
    if (worker) execFileSync(hc, ["rm", worker.address]);
  }
});
