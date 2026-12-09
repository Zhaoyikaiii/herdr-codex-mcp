#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HELP_TEXT = `Usage: hc-zed [codex|agy|shell|attach|install-links|-- <cmd...>]

Launch Codex, Antigravity CLI (agy), or a shell inside herdr-core (hc)
with a matching herdr.space label so it appears directly in Herdr Desktop
and attaches interactively inside the current Zed terminal.

Commands:
  (no args)         Open the interactive single-key launcher menu
  codex [args...]   Launch codex --no-daemon --yolo [args...]
  agy [args...]     Launch agy --dangerously-skip-permissions [args...]
  shell             Launch a Herdr-backed default shell
  attach [args...]  Open hc picker / attach to an existing terminal
  install-links     Open Herdr Desktop file links in Zed (run on the desktop)
  -- <cmd...>       Launch an arbitrary command in Herdr and attach

Environment:
  HC_BIN            Override the hc executable path (default: hc)
  CODEX_BIN         Override the codex executable path (default: codex)
  AGY_BIN           Override the agy executable path (default: agy)
  HERDR_DOCS_PATH   Override path to herdr-core docs.json
  ZED_BIN           Zed CLI executable for install-links
  HERDR_APP_BIN     Herdr Desktop CLI executable for install-links
  HERDR_APP_HOME    Herdr Desktop configuration directory
`;

function expandHome(value, homeDir = os.homedir()) {
  if (value === "~") return homeDir;
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(homeDir, value.slice(2));
  }
  return value;
}

export function normalizeFolder(folder, options = {}) {
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();
  const expanded = expandHome(String(folder), homeDir);
  let resolved;
  if (platform === "win32") {
    resolved = path.win32.resolve(expanded);
    if (options.realpath !== false && process.platform === "win32") {
      try {
        resolved = fs.realpathSync(resolved);
      } catch {
        // Keep path.win32.resolve result if path does not exist locally.
      }
    }
    const root = path.win32.parse(resolved).root;
    const trimmed = resolved.length > root.length ? resolved.replace(/[\\/]+$/, "") : resolved;
    return trimmed.toLowerCase();
  }

  resolved = path.posix.resolve(expanded.replace(/\\/g, "/"));
  if (options.realpath !== false && process.platform !== "win32") {
    try {
      resolved = fs.realpathSync(resolved);
    } catch {
      // Keep resolved path if path does not exist locally.
    }
  }
  return resolved.length > 1 ? resolved.replace(/\/+$/, "") : resolved;
}

export function resolveDocsCandidates(options = {}) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();
  const session = env.HC_SESSION || "default";
  const candidates = [];

  if (env.HERDR_DOCS_PATH) {
    candidates.push(env.HERDR_DOCS_PATH);
  }

  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA || path.win32.join(homeDir, "AppData", "Local");
    candidates.push(path.win32.join(localAppData, "herdr-core", session, "docs.json"));
    return candidates;
  }

  if (env.XDG_STATE_HOME) {
    candidates.push(path.posix.join(env.XDG_STATE_HOME, "herdr-core", session, "docs.json"));
  }
  candidates.push(
    path.posix.join(homeDir, ".local", "state", "herdr-core", session, "docs.json"),
    path.posix.join(homeDir, ".local", "share", "herdr-core", session, "docs.json"),
    path.posix.join(homeDir, "Library", "Application Support", "herdr-core", session, "docs.json"),
  );
  return candidates;
}

export function resolveSpaceId(cwd, options = {}) {
  const normCwd = normalizeFolder(cwd, options);
  const candidates = options.docsPaths ?? resolveDocsCandidates(options);

  for (const docsPath of candidates) {
    try {
      const raw = fs.readFileSync(docsPath, "utf8");
      const parsed = JSON.parse(raw);
      const spaces = parsed?.["herdr-app"]?.value?.spaces;
      if (!Array.isArray(spaces)) continue;
      for (const space of spaces) {
        if (!space?.folder || !space?.id) continue;
        if (normalizeFolder(space.folder, options) === normCwd) {
          return String(space.id);
        }
      }
    } catch {
      // Ignore missing or unreadable docs.json and try next candidate.
    }
  }

  const digest = createHash("sha256").update(normCwd, "utf8").digest("hex").slice(0, 12);
  return `zed-${digest}`;
}

export function extractAddress(output) {
  const text = String(output ?? "").trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.address === "string" && parsed.address) {
      return parsed.address;
    }
  } catch {
    // Fall back to regex when warnings precede or follow JSON.
  }
  const match = text.match(/"address"\s*:\s*"([^"]+)"/);
  return match ? match[1] : null;
}

export function parseLaunchCommand(argv, env = process.env) {
  const codexBin = env.CODEX_BIN || "codex";
  const agyBin = env.AGY_BIN || "agy";

  if (!argv || argv.length === 0) {
    return { action: "menu" };
  }

  const [mode, ...rest] = argv;
  switch (mode) {
    case "-h":
    case "--help":
      return { action: "help" };
    case "install-links":
      if (rest.length) throw new Error("Usage: hc-zed install-links");
      return { action: "install-links" };
    case "codex":
      return { action: "run", command: [codexBin, "--no-daemon", "--yolo", ...rest] };
    case "agy":
      return { action: "run", command: [agyBin, "--dangerously-skip-permissions", ...rest] };
    case "shell":
      return { action: "run", command: [] };
    case "attach":
      return { action: "attach", attachArgs: rest };
    case "--":
      return { action: "run", command: rest };
    default:
      return { action: "run", command: [mode, ...rest] };
  }
}

export function resolveHcBin(options = {}) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();

  if (env.HC_BIN) {
    return env.HC_BIN;
  }

  const fallbacks =
    platform === "win32"
      ? [
          path.win32.join(
            env.LOCALAPPDATA || path.win32.join(homeDir, "AppData", "Local"),
            "Programs",
            "herdr-core",
            "hc.exe",
          ),
        ]
      : [path.posix.join(homeDir, ".local", "bin", "hc")];

  const probe = spawnSync("hc", ["--version"], { stdio: "ignore" });
  if (!probe.error) {
    return "hc";
  }

  for (const candidate of fallbacks) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function readSingleChoice() {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    if (stdin.isTTY && typeof stdin.setRawMode === "function") {
      const wasRaw = Boolean(stdin.isRaw);
      stdin.setRawMode(true);
      stdin.resume();

      const onData = (chunk) => {
        stdin.removeListener("data", onData);
        try {
          stdin.setRawMode(wasRaw);
        } catch {
          // Ignore terminal restoration failures.
        }
        stdin.pause();
        const text = chunk.toString("utf8");
        resolve(text.length > 0 ? text[0] : "");
      };
      stdin.on("data", onData);
      return;
    }

    let buffer = "";
    stdin.setEncoding("utf8");
    stdin.resume();
    const finish = () => {
      stdin.removeListener("data", onData);
      stdin.removeListener("end", finish);
      stdin.pause();
      const firstLine = buffer.split(/\r?\n/, 1)[0].trim();
      resolve(firstLine.length > 0 ? firstLine[0] : "");
    };
    const onData = (chunk) => {
      buffer += chunk;
      if (buffer.includes("\n")) finish();
    };
    stdin.on("data", onData);
    stdin.on("end", finish);
  });
}

async function promptMenu(cwd) {
  process.stderr.write(
    `\x1b[1m[Herdr]\x1b[0m ${cwd}\n` +
      `  [Enter / 1] codex (--no-daemon --yolo)\n` +
      `  [2]         agy (--dangerously-skip-permissions)\n` +
      `  [3]         shell (herdr-backed)\n` +
      `  [4]         attach existing (hc)\n` +
      `  [q]         plain shell\n` +
      `Select [1]: `,
  );
  const ch = await readSingleChoice();
  process.stderr.write("\n");

  if (ch === "" || ch === "\r" || ch === "\n" || ch === "1") return "codex";
  if (ch === "2") return "agy";
  if (ch === "3") return "shell";
  if (ch === "4") return "attach";
  if (ch === "q" || ch === "Q" || ch === "\x1b" || ch === "\x03") return "quit";
  return "codex";
}

function runDirectFallback(command) {
  if (!command || command.length === 0) {
    return 0;
  }
  const [exe, ...args] = command;
  const result = spawnSync(exe, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) {
    process.stderr.write(`hc-zed: failed to run ${exe}: ${result.error.message}\n`);
    return 1;
  }
  return result.status ?? 0;
}

function launchInHerdr(command) {
  const cwd = process.cwd();
  const hcBin = resolveHcBin();

  if (process.env.HC_TERMINAL_ID || !hcBin) {
    return runDirectFallback(command);
  }

  const spaceId = resolveSpaceId(cwd);
  const hcArgs = [
    "run",
    "--bg",
    "--keep",
    "--no-parent",
    "--no-notify",
    "--cwd",
    cwd,
    "--label",
    `herdr.space=${spaceId}`,
    "--json",
  ];
  if (command.length > 0) {
    hcArgs.push("--", ...command);
  }

  const launch = spawnSync(hcBin, hcArgs, { encoding: "utf8" });
  if (launch.error || launch.status !== 0) {
    const detail = (launch.stderr || launch.stdout || launch.error?.message || "").trim();
    process.stderr.write(
      `hc-zed: failed to start in herdr (${detail}), falling back to direct run\n`,
    );
    return runDirectFallback(command);
  }

  const address = extractAddress(launch.stdout);
  if (!address) {
    process.stderr.write(`hc-zed: unexpected hc output: ${(launch.stdout || "").trim()}\n`);
    return runDirectFallback(command);
  }

  const attach = spawnSync(hcBin, ["attach", address], { stdio: "inherit" });
  if (attach.error) {
    process.stderr.write(`hc-zed: failed to attach ${address}: ${attach.error.message}\n`);
    return 1;
  }
  return attach.status ?? 0;
}

export async function main(argv = process.argv.slice(2)) {
  let parsed = parseLaunchCommand(argv, process.env);

  if (parsed.action === "help") {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  if (parsed.action === "install-links") {
    const { installLinks } = await import("./install-zed-links.mjs");
    const layout = installLinks();
    process.stdout.write("Zed file links are enabled in Herdr layout " + layout + ".\n");
    return 0;
  }

  if (parsed.action === "menu") {
    const selected = await promptMenu(process.cwd());
    if (selected === "quit") {
      return 0;
    }
    parsed = parseLaunchCommand([selected], process.env);
  }

  if (parsed.action === "attach") {
    const hcBin = resolveHcBin();
    if (!hcBin) {
      process.stderr.write("hc-zed: hc not found in PATH\n");
      return 1;
    }
    const result = spawnSync(hcBin, parsed.attachArgs ?? [], { stdio: "inherit" });
    return result.status ?? (result.error ? 1 : 0);
  }

  return launchInHerdr(parsed.command ?? []);
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);
  }
}

if (isExecutedDirectly()) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`hc-zed: ${err?.message || err}\n`);
      process.exit(1);
    },
  );
}
