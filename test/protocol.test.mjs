import assert from "node:assert/strict";
import test from "node:test";
import { connect } from "./client.mjs";

test("MCP stdio advertises both tool families and rejects invalid calls before launch", { timeout: 10_000 }, async (testContext) => {
  const client = await connect(testContext);
  assert.deepEqual((await client.request("ping")).result, {});
  const catalog = (await client.request("tools/list")).result.tools;
  assert.deepEqual(catalog.map((tool) => tool.name).sort(), [
    "codex", "codex_reply", "codex_review", "herdr_codex_read",
    "herdr_codex_send", "herdr_codex_start", "herdr_codex_stop", "herdr_codex_wait",
  ]);

  for (const name of ["unknown-tool", "constructor"]) {
    const response = await client.request("tools/call", { name, arguments: {} });
    assert.equal(response.error.code, -32601);
  }

  for (const [name, args, reason] of [
    ["herdr_codex_start", { prompt: "test" }, /cwd/],
    ["herdr_codex_start", { cwd: ".", prompt: "test" }, /absolute path/],
    ["herdr_codex_start", { cwd: process.cwd(), prompt: "test", sandbox: "unsupported" }, /sandbox/],
    ["codex", { cwd: process.cwd(), prompt: "test", sandbox: "unsupported" }, /sandbox/],
    ["herdr_codex_wait", { target: "unused", timeout: -1 }, /non-negative integer/],
  ]) {
    const result = await client.call(name, args);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, reason);
  }
});
