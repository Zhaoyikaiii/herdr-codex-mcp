import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installLinks } from "../bin/install-zed-links.mjs";
import { openFileLink } from "../herdr/hc-zed-links/route.js";

const resolver = fileURLToPath(new URL("../herdr/hc-zed-links/resolve.cjs", import.meta.url));
const ok = stdout => ({ code: 0, stdout, stderr: "" });

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hc-zed-links-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("opens local file URLs and remote paths at their positions through the desktop CLI", async t => {
  const cwd = tempDir(t);
  const name = "demo 中文 #100%.js";
  const file = path.join(cwd, name);
  fs.writeFileSync(file, "");
  const absolute = fs.realpathSync.native(file);
  const opened = [];
  const api = {
    nodeBin: process.execPath, zedBin: "/desktop/zed", resolver,
    hc: async args => {
      assert.deepEqual(args, ["machine", "ls", "--json"]);
      return ok(JSON.stringify({ machines: [{ name: "build", target: "dev@build-host:2222", via: false }] }));
    },
    readTextFile: async filename => fs.readFileSync(filename, "utf8"),
    exec: async (program, args, options) => {
      if (program === "/desktop/zed") {
        assert.equal(options, undefined);
        opened.push(args);
        return ok("");
      }
      if (options) {
        assert.deepEqual(options, { on: "build" });
        assert.equal(program, "node");
      } else {
        assert.equal(program, process.execPath);
      }
      return ok(execFileSync(process.execPath, args, { encoding: "utf8" }));
    },
  };
  const local = { machine: null, cwd };
  const remote = { machine: "build", cwd };
  const url = pathToFileURL(file).href;
  assert.equal(await openFileLink({ source: local, link: { kind: "file", raw: url + "#L6C2", path: file } }, api), "handled");
  assert.deepEqual(opened.pop(), ["--", absolute + ":6:2"]);
  assert.equal(await openFileLink({ source: local, link: { kind: "file", raw: "./" + name + ":9", path: file, line: 9 } }, api), "handled");
  assert.deepEqual(opened.pop(), ["--", absolute + ":9"]);

  const remotePath = process.platform === "win32" ? "/" + absolute.replaceAll("\\", "/") : absolute;
  const remoteUrl = "ssh://dev@build-host:2222" + remotePath.split("/").map(encodeURIComponent).join("/");
  for (const [raw, position] of [["./" + name + ":3:2", ":3:2"], [url + "#L4-L8", ":4"]]) {
    assert.equal(await openFileLink({ source: remote, link: { kind: "file", raw, path: null } }, api), "handled");
    assert.deepEqual(opened.pop(), ["--", remoteUrl + position]);
  }
  for (const raw of ["./", "./missing.ts:7", "file://foreign.invalid/file", "file:///%ZZ"]) {
    assert.equal(await openFileLink({ source: remote, link: { kind: "file", raw, path: null } }, api), "pass");
  }
  if (process.platform !== "win32") {
    fs.writeFileSync(path.join(cwd, "literal:42"), "");
    assert.equal(await openFileLink({ source: remote, link: { kind: "file", raw: "./literal:42", path: null, line: 42 } }, api), "handled");
    assert.match(opened.pop()[1], /\/literal%3A42$/);
  }
  assert.equal(await openFileLink({ source: local, link: { kind: "url", raw: "https://example.org/" } }, api), "pass");
  api.hc = async () => ok(JSON.stringify({ machines: [{ name: "build", target: "unused", via: true }] }));
  assert.equal(await openFileLink({ source: remote, link: { kind: "file", raw: "./item.js" } }, api), "pass");
  assert.deepEqual(opened, []);
});

test("installation preserves the original layout and earlier handlers, and can be repeated", t => {
  const home = tempDir(t);
  const layouts = path.join(home, "layouts");
  fs.mkdirSync(layouts);
  const original = JSON.stringify({ id: "root", type: "row", link_handlers: ["images"] });
  fs.writeFileSync(path.join(layouts, "main.json"), original);
  let active = "main";
  let checks = 0;
  const options = {
    home, programs: { zed: "/custom/zed" },
    app(args) {
      if (args[0] === "status") return JSON.stringify({ layout: active });
      if (args[0] === "check") {
        checks++;
        for (const file of ["link.js", "route.js", "resolve.cjs", "mod.json", "runtime.js"]) {
          assert.ok(fs.statSync(path.join(args[1], file)).isFile());
        }
        return "";
      }
      assert.deepEqual(args, ["do", "layout.clone", "--name", "main"]);
      fs.copyFileSync(path.join(layouts, "main.json"), path.join(layouts, "main-copy.json"));
      active = "main-copy";
      return "";
    },
  };
  assert.equal(installLinks(options), "main-copy");
  assert.equal(installLinks(options), "main-copy");
  const read = name => fs.readFileSync(path.join(layouts, name + ".json"), "utf8");
  assert.equal(read("main"), original);
  assert.deepEqual(JSON.parse(read("main-copy")).link_handlers, ["images", "hc-zed-links"]);
  assert.equal(checks, 2);
  const runtime = path.join(home, "mods/hc-zed-links/runtime.js");
  assert.ok(fs.readFileSync(runtime, "utf8").includes('"/custom/zed"'));
  fs.writeFileSync(runtime, "// belongs to another mod\n");
  assert.throws(() => installLinks(options), /already occupies/);
  assert.equal(fs.readFileSync(runtime, "utf8"), "// belongs to another mod\n");
});
