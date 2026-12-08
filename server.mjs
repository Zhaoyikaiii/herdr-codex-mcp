#!/usr/bin/env node
import { spawn } from "node:child_process";
import { delimiter, dirname, isAbsolute } from "node:path";
import readline from "node:readline";

const CODEX_BIN = process.env.CODEX_BIN || "codex";
const HC_BIN = process.env.HC_BIN || "hc";
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_WAIT_SECONDS = 30;
const WORKER_LABEL = "herdr-codex-mcp";

const TOOLS = [
  {
    name: "herdr_codex_start",
    description:
      "Start interactive Codex in a Herdr terminal. Run the MCP client inside a Herdr pane to show the worker under its parent in the Agents sidebar. Returns the terminal address and parent.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description:
            "Initial task instructions for Codex, including target files, constraints, and verification commands.",
        },
        cwd: {
          type: "string",
          description: "Absolute path to the working directory / repository root.",
        },
        name: {
          type: "string",
          description:
            "Optional unique terminal name (1-32 chars of a-z, 0-9, -, _), e.g. `codex-auth-fix`.",
        },
        sandbox: {
          type: "string",
          enum: ["workspace-write", "read-only"],
          default: "workspace-write",
          description:
            "Codex sandbox mode. Use `workspace-write` for implementation and `read-only` for inspection.",
        },
        model: {
          type: "string",
          description:
            "Optional model override. Omit to use the configured Codex model.",
        },
        reasoning_effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh"],
          description:
            "Optional reasoning effort override. Omit to use the configured Codex reasoning effort.",
        },
        worktree: {
          type: "boolean",
          description:
            "Run Codex in a new managed Git worktree instead of modifying the current checkout.",
        },
        wait: {
          type: "boolean",
          default: false,
          description:
            "If true, wait for the initial turn to finish before returning (up to `timeout` seconds). Leave false to return immediately with the terminal address so you can launch parallel workers or call `herdr_codex_wait` later.",
        },
        timeout: {
          type: "integer",
          default: DEFAULT_WAIT_SECONDS,
          description: "Wait timeout in seconds when `wait` is true.",
        },
        lines: {
          type: "integer",
          default: 80,
          description: "History lines to include from screen read when `wait` is true.",
        },
      },
      required: ["prompt", "cwd"],
    },
  },
  {
    name: "herdr_codex_send",
    description:
      "Send follow-up instructions or review feedback into an existing live Herdr-managed Codex terminal (`hc send`).",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Herdr terminal address (e.g. `t11`) or name (e.g. `codex-auth-fix`).",
        },
        prompt: {
          type: "string",
          description: "Follow-up prompt or review feedback to send into the Codex terminal.",
        },
        wait: {
          type: "boolean",
          default: true,
          description:
            "If true, wait for the turn started by this message to finish and include the screen output.",
        },
        timeout: {
          type: "integer",
          default: DEFAULT_WAIT_SECONDS,
          description: "Wait timeout in seconds when `wait` is true.",
        },
        lines: {
          type: "integer",
          default: 80,
          description: "History lines to include from screen read when `wait` is true.",
        },
      },
      required: ["target", "prompt"],
    },
  },
  {
    name: "herdr_codex_wait",
    description:
      "Wait for a Herdr-managed Codex terminal to stop working (`done`, `idle`, `blocked`, `error`, or exit) and return its status plus screen snapshot.",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Herdr terminal address (e.g. `t11`) or name.",
        },
        timeout: {
          type: "integer",
          default: DEFAULT_WAIT_SECONDS,
          description: "Maximum seconds to wait before returning a check-in.",
        },
        lines: {
          type: "integer",
          default: 80,
          description: "History lines above the visible screen to include.",
        },
      },
      required: ["target"],
    },
  },
  {
    name: "herdr_codex_read",
    description:
      "Inspect a Herdr-managed terminal's live status and screen snapshot, or list all live Herdr terminals when `target` is omitted.",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description:
            "Herdr terminal address or name. Omit to list all live Herdr terminals (`hc ls`).",
        },
        lines: {
          type: "integer",
          default: 80,
          description: "History lines above the visible screen to include.",
        },
      },
    },
  },
  {
    name: "herdr_codex_stop",
    description:
      "Terminate and optionally remove a Herdr-managed Codex terminal once its work is accepted or cancelled.",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Herdr terminal address (e.g. `t11`) or name.",
        },
        remove: {
          type: "boolean",
          default: true,
          description: "Also remove the finished terminal record (`hc rm`) after killing it.",
        },
      },
      required: ["target"],
    },
  },
  {
    name: "codex",
    description:
      "Run headless Codex (`codex exec`) and return its response and session_id for `codex_reply`. For a visible Herdr worker use `herdr_codex_start`.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description:
            "Task instructions for Codex, including target files, constraints, and verification commands.",
        },
        cwd: {
          type: "string",
          description: "Absolute path to the working directory / repository root.",
        },
        sandbox: {
          type: "string",
          enum: ["workspace-write", "read-only"],
          default: "workspace-write",
          description:
            "Codex sandbox mode. Use `workspace-write` for implementation and `read-only` for inspection.",
        },
        model: {
          type: "string",
          description:
            "Optional model override. Omit to use the configured Codex model.",
        },
        reasoning_effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh"],
          description:
            "Optional reasoning effort override. Omit to use the configured Codex reasoning effort.",
        },
        worktree: {
          type: "boolean",
          description:
            "Run Codex in a new managed Git worktree instead of modifying the current checkout.",
        },
        skip_git_repo_check: {
          type: "boolean",
          description: "Allow running Codex in a directory that is not a Git repository.",
        },
      },
      required: ["prompt", "cwd"],
    },
  },
  {
    name: "codex_reply",
    description:
      "Continue an existing headless Codex CLI session (`codex exec resume`) with follow-up instructions or review feedback.",
    inputSchema: {
      type: "object",
      properties: {
        session_id: {
          type: "string",
          description: "The session_id returned by a previous `codex` call.",
        },
        prompt: {
          type: "string",
          description: "Follow-up prompt or review feedback for Codex.",
        },
        cwd: {
          type: "string",
          description: "Absolute path to the working directory.",
        },
        model: {
          type: "string",
          description: "Optional Codex model override.",
        },
        reasoning_effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh"],
          description: "Optional `model_reasoning_effort` override.",
        },
      },
      required: ["session_id", "prompt", "cwd"],
    },
  },
  {
    name: "codex_review",
    description:
      "Run Codex non-interactive code review (`codex review`) on uncommitted changes, a base branch diff, or a commit.",
    inputSchema: {
      type: "object",
      properties: {
        cwd: {
          type: "string",
          description: "Absolute path to the Git repository.",
        },
        base: {
          type: "string",
          description: "Base branch name to diff against (`--base`).",
        },
        commit: {
          type: "string",
          description: "Commit SHA to review (`--commit`).",
        },
        uncommitted: {
          type: "boolean",
          description:
            "Review staged, unstaged, and untracked changes (`--uncommitted`). Default when neither `base` nor `commit` is provided.",
        },
        title: {
          type: "string",
          description: "Optional title for the review summary (`--title`).",
        },
      },
      required: ["cwd"],
    },
  },
];

const activeChildren = new Set();

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function sendResult(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function buildEnv() {
  const pathParts = new Set((process.env.PATH ?? "").split(delimiter).filter(Boolean));
  pathParts.add(dirname(process.execPath));
  return { ...process.env, PATH: [...pathParts].join(delimiter) };
}

function runCommand(bin, args, { cwd, stdinText } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      env: buildEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    activeChildren.add(child);

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    child.on("error", (err) => {
      activeChildren.delete(child);
      reject(err);
    });

    child.on("close", (code, signal) => {
      activeChildren.delete(child);
      resolve({ code, signal, stdout, stderr });
    });

    if (stdinText !== undefined) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();
  });
}

function requireString(args, key) {
  const val = args?.[key];
  if (typeof val !== "string" || val.trim() === "") {
    throw new Error(`Missing or invalid required parameter: ${key}`);
  }
  return val;
}

function workingDirectory(args) {
  const cwd = requireString(args, "cwd");
  if (!isAbsolute(cwd)) {
    throw new Error("cwd must be an absolute path on the machine running this bridge");
  }
  return cwd;
}

function sandboxMode(args) {
  const mode = args.sandbox ?? "workspace-write";
  if (mode !== "workspace-write" && mode !== "read-only") {
    throw new Error("sandbox must be workspace-write or read-only");
  }
  return mode;
}

function positiveInt(val, fallback) {
  if (val === undefined || val === null) {
    return fallback;
  }
  const n = Number(val);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`Expected non-negative integer, got: ${val}`);
  }
  return n;
}

function compactScreen(raw) {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatCommandError(label, res) {
  const detail = [
    `${label} failed (exit=${res.code ?? "null"}, signal=${res.signal ?? "none"})`,
    res.stdout.trim() ? `stdout:\n${res.stdout.trim()}` : null,
    res.stderr.trim() ? `stderr:\n${res.stderr.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { isError: true, content: [{ type: "text", text: detail }] };
}

async function readHerdrScreen(target, lines) {
  const res = await runCommand(HC_BIN, ["read", "--lines", String(lines), "--", target]);
  if (res.code !== 0) {
    throw new Error(`hc read ${target} failed: ${res.stderr.trim() || res.stdout.trim() || `exit ${res.code}`}`);
  }
  return compactScreen(res.stdout) || "(empty screen)";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isStartupSettleRefusal(res) {
  if (res.code !== 5) {
    return false;
  }
  const text = `${res.stderr}\n${res.stdout}`;
  return text.includes("nothing was typed") && text.includes("still starting");
}

async function sendAfterStartupSettle(sendArgs, maxWaitMs = 15000) {
  const deadline = Date.now() + maxWaitMs;
  let sendRes = await runCommand(HC_BIN, sendArgs);
  while (isStartupSettleRefusal(sendRes) && Date.now() < deadline) {
    await sleep(500);
    sendRes = await runCommand(HC_BIN, sendArgs);
  }
  return sendRes;
}

async function handleHerdrCodexStart(args) {
  const prompt = requireString(args, "prompt");
  const cwd = workingDirectory(args);
  const sandbox = sandboxMode(args);
  const shouldWait = args.wait === true;
  const timeout = positiveInt(args.timeout, DEFAULT_WAIT_SECONDS);
  const lines = positiveInt(args.lines, 80);

  const hcArgs = [
    "run",
    "--bg",
    "--json",
    "--no-notify",
    "--outlive-parent",
    "--label",
    `${WORKER_LABEL}=1`,
    "--cwd",
    cwd,
  ];
  if (args.name) {
    hcArgs.push("--name", args.name);
  }
  hcArgs.push("--", CODEX_BIN, "--no-daemon", "-s", sandbox, "-a", "never");
  if (args.model) {
    hcArgs.push("-m", args.model);
  }
  if (args.reasoning_effort) {
    hcArgs.push("-c", `model_reasoning_effort="${args.reasoning_effort}"`);
  }
  if (args.worktree) {
    hcArgs.push("--worktree");
  }

  const runRes = await runCommand(HC_BIN, hcArgs, { cwd });
  if (runRes.code !== 0) {
    return formatCommandError("hc run", runRes);
  }

  const info = JSON.parse(runRes.stdout.trim());
  const target = info.address;

  const readyRes = await runCommand(HC_BIN, [
    "wait",
    "--json",
    "--timeout",
    "60",
    "--",
    target,
  ]);
  if (readyRes.code !== 0) {
    return formatCommandError(`hc wait (ready) ${target}`, readyRes);
  }
  const ready = JSON.parse(readyRes.stdout);
  if (ready.reason !== "status" || !["idle", "done"].includes(ready.status)) {
    return {
      isError: true,
      content: [{
        type: "text",
        text: `terminal: ${target}\nInitial prompt not sent (reason=${ready.reason}, status=${ready.status ?? "none"}). Inspect this terminal in Herdr for sign-in or folder trust, then use herdr_codex_send on the same address.`,
      }],
    };
  }

  const sendArgs = ["send", "--json"];
  if (shouldWait) {
    sendArgs.push("--wait", "--timeout", String(timeout));
  }
  sendArgs.push("--", target, prompt);

  const sendRes = await sendAfterStartupSettle(sendArgs);
  if (sendRes.code !== 0) {
    return formatCommandError(`hc send ${target}`, sendRes);
  }
  const sendInfo = JSON.parse(sendRes.stdout.trim());

  const parts = [
    `terminal: ${info.address}${info.name ? ` (name: ${info.name})` : ""}`,
    `parent: ${info.parent ?? "none (start your MCP client in a Herdr pane to group workers in the sidebar)"}`,
    `agent: ${info.agent ?? "codex"} | state: ${info.state} | cwd: ${info.cwd}`,
  ];

  if (!shouldWait) {
    parts.push(`send: ${JSON.stringify(sendInfo)}`);
    parts.push(
      "Use `herdr_codex_wait` for the outcome or `herdr_codex_read` for a snapshot."
    );
    return { content: [{ type: "text", text: parts.join("\n") }] };
  }

  const screen = await readHerdrScreen(target, lines);
  parts.push(`send: ${JSON.stringify(sendInfo)}`);
  parts.push(`--- screen ---\n${screen}`);
  return { content: [{ type: "text", text: parts.join("\n\n") }] };
}

async function handleHerdrCodexSend(args) {
  const target = requireString(args, "target");
  const prompt = requireString(args, "prompt");
  const shouldWait = args.wait !== false;
  const timeout = positiveInt(args.timeout, DEFAULT_WAIT_SECONDS);
  const lines = positiveInt(args.lines, 80);

  const info = await getHerdrTerminal(target);
  if (info.state !== "live" || info.status?.app !== "codex") {
    throw new Error(`${target} must be a live terminal reporting Codex status`);
  }
  const hcArgs = ["send", "--json"];
  if (shouldWait) {
    hcArgs.push("--wait", "--timeout", String(timeout));
  }
  hcArgs.push("--", info.address, prompt);

  const sendRes = await runCommand(HC_BIN, hcArgs);
  if (sendRes.code !== 0) {
    return formatCommandError(`hc send ${target}`, sendRes);
  }

  const sendInfo = JSON.parse(sendRes.stdout.trim());
  const parts = [`target: ${target}`, `send: ${JSON.stringify(sendInfo)}`];
  if (shouldWait) {
    const screen = await readHerdrScreen(info.address, lines);
    parts.push(`--- screen ---\n${screen}`);
  }
  return { content: [{ type: "text", text: parts.join("\n\n") }] };
}

async function handleHerdrCodexWait(args) {
  const target = requireString(args, "target");
  const timeout = positiveInt(args.timeout, DEFAULT_WAIT_SECONDS);
  const lines = positiveInt(args.lines, 80);

  const waitRes = await runCommand(HC_BIN, [
    "wait",
    "--json",
    "--timeout",
    String(timeout),
    "--",
    target,
  ]);
  if (waitRes.code !== 0) {
    return formatCommandError(`hc wait ${target}`, waitRes);
  }

  const waitInfo = JSON.parse(waitRes.stdout.trim());
  const address = qualifiedAddress(target, waitInfo.terminal ?? target);
  const screen = await readHerdrScreen(address, lines);
  const text = [
    `target: ${address}`,
    `wait: reason=${waitInfo.reason}, status=${waitInfo.status ?? "none"}, turn=${waitInfo.turn ?? 0}, ended=${waitInfo.ended}`,
    `--- screen ---\n${screen}`,
  ].join("\n\n");
  return { content: [{ type: "text", text }] };
}

function qualifiedAddress(target, address) {
  const separator = target.indexOf("/");
  return separator < 0 || address.includes("/") ? address : target.slice(0, separator + 1) + address;
}

async function getHerdrTerminal(target) {
  const result = await runCommand(HC_BIN, ["get", "--json", "--", target]);
  if (result.code !== 0) {
    throw new Error(`hc get ${target} failed: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}`);
  }
  const info = JSON.parse(result.stdout);
  info.address = qualifiedAddress(target, info.address);
  return info;
}

async function handleHerdrCodexRead(args) {
  const lines = positiveInt(args?.lines, 80);
  if (!args?.target) {
    const lsRes = await runCommand(HC_BIN, ["ls", "--json"]);
    if (lsRes.code !== 0) {
      return formatCommandError("hc ls", lsRes);
    }
    return { content: [{ type: "text", text: lsRes.stdout.trim() }] };
  }

  const target = requireString(args, "target");
  const info = await getHerdrTerminal(target);
  const screen = await readHerdrScreen(info.address, lines);
  const summary = {
    address: info.address,
    name: info.name,
    parent: info.parent ?? null,
    where: info.labels?.where ?? null,
    state: info.state,
    status: info.status,
    turn: info.turn,
    cwd: info.foreground?.cwd ?? info.cwd,
    title: info.title,
  };
  return {
    content: [
      {
        type: "text",
        text: `${JSON.stringify(summary)}\n\n--- screen ---\n${screen}`,
      },
    ],
  };
}

async function handleHerdrCodexStop(args) {
  const target = requireString(args, "target");
  const shouldRemove = args.remove !== false;

  const info = await getHerdrTerminal(target);
  if (info.labels?.[WORKER_LABEL] !== "1" && info.status?.app !== "codex") {
    throw new Error(`${target} must be a Codex terminal or a worker created by this bridge`);
  }

  const notes = [];
  if (info.state === "live") {
    const killRes = await runCommand(HC_BIN, ["kill", "--", info.address]);
    if (killRes.code !== 0) {
      return formatCommandError(`hc kill ${target}`, killRes);
    }
    notes.push(`killed ${info.address}${info.name ? ` (${info.name})` : ""}`);
  } else {
    notes.push(`${info.address} was already ${info.state}`);
  }

  if (shouldRemove) {
    const rmRes = await runCommand(HC_BIN, ["rm", "--", info.address]);
    if (rmRes.code !== 0) {
      return formatCommandError(`hc rm ${info.address}`, rmRes);
    }
    notes.push(`removed ${info.address}`);
  }

  return { content: [{ type: "text", text: notes.join("; ") }] };
}

function parseJsonlOutput(stdout) {
  let sessionId = null;
  const messages = [];
  const errors = [];
  let usage = null;

  for (const rawLine of stdout.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith("{")) {
      continue;
    }
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }

    if (event.type === "thread.started" && typeof event.thread_id === "string") {
      sessionId = event.thread_id;
    } else if (
      event.type === "item.completed" &&
      event.item?.type === "agent_message" &&
      typeof event.item.text === "string"
    ) {
      messages.push(event.item.text);
    } else if (event.type === "turn.completed" && event.usage) {
      usage = event.usage;
    } else if (event.type === "error" || event.type === "turn.failed") {
      const msg = event.message ?? event.error?.message ?? JSON.stringify(event);
      errors.push(msg);
    }
  }

  return { sessionId, messages, errors, usage };
}

function formatExecToolResult(parsed, fallbackSessionId) {
  const sid = parsed.sessionId ?? fallbackSessionId;
  const parts = [];
  if (sid) {
    parts.push(`session_id: ${sid}`);
  }
  if (parsed.messages.length > 0) {
    parts.push(parsed.messages.join("\n\n"));
  }
  if (parsed.usage) {
    parts.push(
      `usage: input=${parsed.usage.input_tokens ?? 0} (cached=${parsed.usage.cached_input_tokens ?? 0}), output=${parsed.usage.output_tokens ?? 0}, reasoning=${parsed.usage.reasoning_output_tokens ?? 0}`
    );
  }
  return parts.join("\n\n");
}

async function handleCodex(args) {
  const prompt = requireString(args, "prompt");
  const cwd = workingDirectory(args);
  const sandbox = sandboxMode(args);

  const cliArgs = [
    "exec",
    "--json",
    "-C",
    cwd,
    "--sandbox",
    sandbox,
    "-c",
    'approval_policy="never"',
  ];
  if (args.model) {
    cliArgs.push("--model", args.model);
  }
  if (args.reasoning_effort) {
    cliArgs.push("-c", `model_reasoning_effort="${args.reasoning_effort}"`);
  }
  if (args.worktree) {
    cliArgs.push("--worktree");
  }
  if (args.skip_git_repo_check) {
    cliArgs.push("--skip-git-repo-check");
  }
  cliArgs.push("-");

  const res = await runCommand(CODEX_BIN, cliArgs, { cwd, stdinText: prompt });
  const parsed = parseJsonlOutput(res.stdout);

  if (res.code !== 0 || parsed.errors.length > 0) {
    const detail = [
      parsed.sessionId ? `session_id: ${parsed.sessionId}` : null,
      `codex exec failed (exit=${res.code ?? "null"}, signal=${res.signal ?? "none"})`,
      parsed.errors.length > 0 ? `errors:\n${parsed.errors.join("\n")}` : null,
      res.stderr.trim() ? `stderr:\n${res.stderr.trim()}` : null,
    ]
      .filter(Boolean)
      .join("\n\n");
    return { isError: true, content: [{ type: "text", text: detail }] };
  }

  return {
    content: [{ type: "text", text: formatExecToolResult(parsed, null) }],
  };
}

async function handleCodexReply(args) {
  const sessionId = requireString(args, "session_id");
  const prompt = requireString(args, "prompt");
  const cwd = workingDirectory(args);

  const cliArgs = [
    "exec",
    "resume",
    "--json",
    "-c",
    'approval_policy="never"',
  ];
  if (args.model) {
    cliArgs.push("--model", args.model);
  }
  if (args.reasoning_effort) {
    cliArgs.push("-c", `model_reasoning_effort="${args.reasoning_effort}"`);
  }
  cliArgs.push("--", sessionId, "-");

  const res = await runCommand(CODEX_BIN, cliArgs, { cwd, stdinText: prompt });
  const parsed = parseJsonlOutput(res.stdout);

  if (res.code !== 0 || parsed.errors.length > 0) {
    const detail = [
      `session_id: ${parsed.sessionId ?? sessionId}`,
      `codex exec resume failed (exit=${res.code ?? "null"}, signal=${res.signal ?? "none"})`,
      parsed.errors.length > 0 ? `errors:\n${parsed.errors.join("\n")}` : null,
      res.stderr.trim() ? `stderr:\n${res.stderr.trim()}` : null,
    ]
      .filter(Boolean)
      .join("\n\n");
    return { isError: true, content: [{ type: "text", text: detail }] };
  }

  return {
    content: [{ type: "text", text: formatExecToolResult(parsed, sessionId) }],
  };
}

async function handleCodexReview(args) {
  const cwd = workingDirectory(args);
  const cliArgs = ["review"];

  if (args.base) {
    cliArgs.push("--base", args.base);
  } else if (args.commit) {
    cliArgs.push("--commit", args.commit);
  } else if (args.uncommitted !== false) {
    cliArgs.push("--uncommitted");
  }
  if (args.title) {
    cliArgs.push("--title", args.title);
  }

  const res = await runCommand(CODEX_BIN, cliArgs, { cwd });
  if (res.code !== 0) {
    return formatCommandError("codex review", res);
  }

  const output = res.stdout.trim() || res.stderr.trim() || "(no review output)";
  return { content: [{ type: "text", text: output }] };
}

const TOOL_HANDLERS = {
  herdr_codex_start: handleHerdrCodexStart,
  herdr_codex_send: handleHerdrCodexSend,
  herdr_codex_wait: handleHerdrCodexWait,
  herdr_codex_read: handleHerdrCodexRead,
  herdr_codex_stop: handleHerdrCodexStop,
  codex: handleCodex,
  codex_reply: handleCodexReply,
  codex_review: handleCodexReview,
};

async function handleRequest(req) {
  const { id, method, params } = req;

  if (id === undefined || id === null) {
    return;
  }

  if (method === "initialize") {
    sendResult(id, {
      protocolVersion: PROTOCOL_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: "herdr-codex-mcp", version: "1.0.0" },
    });
    return;
  }

  if (method === "ping") {
    sendResult(id, {});
    return;
  }

  if (method === "tools/list") {
    sendResult(id, { tools: TOOLS });
    return;
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    if (!Object.hasOwn(TOOL_HANDLERS, toolName)) {
      sendError(id, -32601, `Unknown tool: ${toolName}`);
      return;
    }
    const handler = TOOL_HANDLERS[toolName];
    try {
      const result = await handler(params?.arguments ?? {});
      sendResult(id, result);
    } catch (err) {
      sendResult(id, {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
      });
    }
    return;
  }

  sendError(id, -32601, `Method not found: ${method}`);
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) {
    return;
  }
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch (err) {
    sendError(null, -32700, `Parse error: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  handleRequest(req).catch((err) => {
    if (req?.id !== undefined && req?.id !== null) {
      sendError(req.id, -32603, err instanceof Error ? err.message : String(err));
    }
  });
});

rl.on("close", () => {
  for (const child of activeChildren) {
    child.kill("SIGTERM");
  }
  process.exit(0);
});
