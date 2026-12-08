import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export async function connect(testContext) {
  const entry = fileURLToPath(new URL("../server.mjs", import.meta.url));
  const server = spawn(process.execPath, [entry], { stdio: ["pipe", "pipe", "inherit"] });
  const closed = once(server, "close");
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  let nextId = 0;

  testContext.after(async () => {
    server.stdin.end();
    const [code] = await closed;
    assert.equal(code, 0);
  });

  async function request(method, params = {}) {
    const id = ++nextId;
    server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    const reply = await lines.next();
    assert.equal(reply.done, false, "MCP server closed before replying");
    const message = JSON.parse(reply.value);
    assert.equal(message.id, id);
    return message;
  }

  const hello = await request("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "herdr-codex-test", version: "1.0.0" },
  });
  assert.equal(hello.result.serverInfo.name, "herdr-codex-mcp");
  assert.equal(hello.result.protocolVersion, "2025-11-25");
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  return {
    request,
    async call(name, args) {
      const reply = await request("tools/call", { name, arguments: args });
      assert.equal(reply.error, undefined);
      return reply.result;
    },
  };
}
