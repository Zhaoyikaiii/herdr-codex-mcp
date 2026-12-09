# Herdr Codex MCP

**English** · [简体中文](README.zh-CN.md)

Start an interactive Codex session from an MCP client and follow its progress in Herdr’s **Agents** sidebar. The client gets a terminal address it can use to read the screen, send another prompt, or stop the session. This guide uses Gemini in Antigravity CLI (`agy`). Other MCP clients that support stdio can launch the same bridge.

```text
MCP client in a Herdr workspace terminal
  |
  +-- stdio --> herdr-codex-mcp --> hc run --> Codex terminal
                                                   |
Herdr Agents sidebar <------- parent and status ---+
```

Herdr sets `HC_TERMINAL_ID` in each workspace terminal. The bridge inherits it, so Herdr Core records the calling terminal as the Codex worker’s `parent`. The worker can then appear under its parent even before you give it a tab. A custom launcher that passes `--no-parent` creates a standalone terminal. [How Herdr groups workers](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md#L130-L159)

## 1. Prepare the machine and workspace

On the machine where Codex will work, install Git, Node.js 20 or later, npm, Herdr Core (`hc`), Codex CLI, and your MCP client. The examples use a POSIX shell. [Herdr Core installation](https://github.com/herdrdev/herdr-core#install) · [Antigravity CLI](https://antigravity.google/docs/ide-getting-started/) · [Codex CLI](https://github.com/openai/codex#quickstart)

```sh
curl -fsSL https://releases.herdr.dev/core/install.sh | sh
curl -fsSL https://antigravity.google/cli/install.sh | bash
npm install -g @openai/codex
```

Run these checks as the user who will run the project. Codex must support `--no-daemon`. The final command checks whether processes launched by Herdr Core can find Node.js and Codex.

```sh
node --version
hc --version
agy --version
codex --version
codex --help | grep -- --no-daemon
hc server start
hc server status
hc exec 'command -v node && command -v codex'
```

Sign in with `codex login` and verify with `codex login status`. On a remote machine, `codex login --device-auth` lets you finish authorization on a device with a browser. If you use `agy`, follow its sign-in prompts too. [Codex login options](https://developers.openai.com/codex/cli/reference/#codex-login)

In Herdr Desktop, open a workspace in your project directory. For local development, select the local machine. For remote development, such as a Windows desktop connected to Linux, add the SSH host under **Settings → Machines** and open the workspace on that host. [Connecting Herdr to another machine](https://github.com/herdrdev/herdr-app#work-on-another-machine)

In that workspace, run `codex --no-daemon -s read-only` once from the project root. If Codex asks whether to trust the folder, review the path and make your choice. Once you reach the Codex prompt, enter `/quit`.

## 2. Install and register the MCP server

Install the command from GitHub on the development machine and register it with your client.

```sh
npm install --global git+https://github.com/Zhaoyikaiii/herdr-codex-mcp.git
command -v herdr-codex-mcp hc-zed
agy mcp add codex herdr-codex-mcp
agy mcp list
```

`agy mcp add` creates or updates the server entry named `codex`. If you already use that name, register the bridge as `herdr-codex` and use that name when asking Gemini to call it. For clients configured through `mcpServers`, merge the example JSON entry into your configuration. Its command is `herdr-codex-mcp` and its transport is stdio. [Example configuration](examples/mcp_config.json) · [Antigravity MCP configuration](https://antigravity.google/docs/mcp/)

**To run from source**, register Node.js and the script by absolute path. These commands resolve the paths from your shell and checkout. This also works when the MCP client starts with a different `PATH` from your interactive shell.

```sh
git clone https://github.com/Zhaoyikaiii/herdr-codex-mcp.git
cd herdr-codex-mcp
npm test

agy mcp add \
  --env "HC_BIN=$(command -v hc)" \
  --env "CODEX_BIN=$(command -v codex)" \
  codex "$(command -v node)" "$PWD/server.mjs"
agy mcp list
```

`HC_BIN` and `CODEX_BIN` override the executable names, which default to `hc` and `codex`. In an existing `agy` session, open `/mcp`, select the server, and choose **Restart**.

## 3. Verify a worker in Herdr

Run the following commands **in your project’s Herdr workspace terminal**. Note the absolute project path from `pwd -P` and the parent terminal address from `HC_TERMINAL_ID`. The `hc get` output includes the terminal’s `herdr.space` and `herdr.tab` labels.

```sh
pwd -P
printf '%s\n' "$HC_TERMINAL_ID"
hc get --json "$HC_TERMINAL_ID"
agy
```

Send this request to Gemini. Codex handles `/status` locally, so this checks the integration without requiring a model response.

> Call herdr_codex_start on the codex server. Use the current project’s absolute path for cwd, sidebar-demo for name, read-only for sandbox, /status for prompt, and false for wait. Report the returned terminal and parent, and leave the terminal open.

- **In Gemini**, `terminal` is the new worker’s address. Its `parent` should match the address you recorded before starting `agy`.
- **In Herdr**, expand Gemini in the Agents sidebar and click the Codex worker to preview its terminal. Choose **Keep as tab** to give it a tab.
- **In a shell on the development machine**, run `hc get --json sidebar-demo`. A live Codex session reports `state: live` and `status.app: codex`. Its current activity is in `status.state`.

To try a model task, ask Gemini to call `herdr_codex_send` with the returned address and a prompt such as “Read the README and tell me its top-level heading.” Call `herdr_codex_wait` for the result. When you finish the demo, close `sidebar-demo` with `herdr_codex_stop`.

## Tools

| Tool | Required arguments | Behavior |
| --- | --- | --- |
| `herdr_codex_start` | `cwd`, `prompt` | Starts interactive Codex, sends the initial prompt, and returns the terminal and parent addresses. Defaults to `wait=false`. |
| `herdr_codex_read` | None | With `target`, returns status, parent, and screen contents. Without a target, lists all live terminals in the Core. |
| `herdr_codex_wait` | `target` | Returns the reason the wait ended and a screen snapshot. The default wait is 30 seconds. With `reason=timeout`, the task can still be running. |
| `herdr_codex_send` | `target`, `prompt` | Sends a follow-up to the same Codex session and waits for that turn by default. |
| `herdr_codex_stop` | `target` | Ends the session and removes its terminal record by default. Set `remove=false` to keep the finished record. |
| `codex` | `cwd`, `prompt` | Runs headless `codex exec` and returns the response and `session_id`. |
| `codex_reply` | `cwd`, `session_id`, `prompt` | Continues a headless session with `codex exec resume`. |
| `codex_review` | `cwd` | Runs `codex review` on uncommitted changes by default. Supply `base` or `commit` to choose another review target. |

Use the five `herdr_codex_*` tools for sessions you want to see in the sidebar. The three headless tools return their results directly to the client. A `target` can be a terminal address or a name. Give parallel workers distinct names. To inspect a result yourself, read the screen or keep it as a tab before ending the session.

`herdr_codex_start` and `codex` use `workspace-write` by default and accept `read-only`. Both use the current account’s Codex settings and credentials with approval policy `never`. Optional `model`, `reasoning_effort`, and `worktree` arguments select a model, set its reasoning effort, or request a separate Git worktree. Screen snapshots are returned to the calling MCP client.

## Zed Agent integration (`hc-zed`)

This package also ships a cross-platform `hc-zed` CLI so interactive `codex` and `agy` sessions opened from Zed's Agent Terminal Threads run inside Herdr Core and appear directly in Herdr Desktop—both locally and over SSH remotes.

Configure Zed's `settings.json` (see [examples/zed_settings.json](examples/zed_settings.json)):

```json
{
  "agent": {
    "terminal_init_command": "hc-zed"
  },
  "terminal": {
    "shell": "system"
  }
}
```

Keep `terminal.shell` set to `"system"` instead of pointing it at the interactive `hc` picker; hijacking `terminal.shell` causes Zed's `terminal_init_command` to collide with the picker and hang.

What `hc-zed` does when Zed opens an Agent Terminal Thread:

1. Displays a single-key menu (`Enter`/`1` for `codex --no-daemon --yolo`, `2` for `agy --dangerously-skip-permissions`, `3` for a Herdr-backed shell, `4` to attach an existing terminal, `q` for a plain shell). You can also invoke `hc-zed codex`, `hc-zed agy`, `hc-zed shell`, or `hc-zed attach` directly—or set `terminal_init_command` to `"hc-zed codex"` / `"hc-zed agy"` to skip the menu.
2. Reuses an existing Herdr Space ID matching the current project directory in `docs.json`, or generates a deterministic `zed-<hash>` Space ID so sessions in the same project group as tabs in one Space.
3. Launches the CLI with `hc run --bg --keep --no-parent --no-notify --label herdr.space=<id>` and attaches the Zed terminal via `hc attach`. Because the session runs inside Herdr with `HC_TERMINAL_ID` set, any Codex workers delegated from `agy` through `herdr-codex-mcp` also appear under that tab in Herdr's **Agents** sidebar.

### Open a Herdr file link in Zed

On the computer running Herdr Desktop (0.1.17 or later) and Zed, install this package, open Herdr Desktop, and run the following once for the layout you use.

```sh
hc-zed install-links
```

Ctrl-click `./src/main.ts:42:3` in a Herdr terminal (Cmd-click on macOS) to jump to line 42, column 3 in Zed. A file in an already-open project uses its project window. Local files and files on Herdr SSH machines are supported, including `file://` links with `#L42` anchors. For SSH, the handler uses the machine’s configured SSH target and the clicked terminal’s working directory. Zed must have access to that SSH target, and `node` must be on Herdr’s PATH on the SSH host.

The installer duplicates a built-in layout or updates the active personal layout. It adds `hc-zed-links` after existing link handlers. To disable it, remove that name from the layout’s `link_handlers` list. Run the installer again after updating the package or moving Node or Zed. Set `ZED_BIN` or `HERDR_APP_BIN` to the absolute path of the respective CLI executable if discovery needs an override.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Gemini works, but the worker is missing from the sidebar | Check the new terminal’s `parent`. If it is empty, start `agy` inside a Herdr workspace terminal, reconnect the server in `/mcp`, and start a new worker. Custom launchers must preserve `HC_TERMINAL_ID`. |
| Codex is already running in a standalone terminal | Run `hc ls` in a Herdr terminal on the same machine. Ctrl-click the terminal address (Cmd-click on macOS) and choose **Keep as tab** in the preview. [Herdr terminal previews](https://github.com/herdrdev/herdr-app#find-your-work) |
| Startup returns `Initial prompt not sent` | Preview the returned terminal or open it from another shell with `hc attach <address>`. Complete sign-in or the folder trust prompt. Once Codex is ready, call `herdr_codex_send` on the same address. Press `Ctrl+\` to detach. |
| The client cannot find an executable | Check that the registered command is on the client’s `PATH`. Run `hc exec 'command -v node && command -v codex'` to check Core’s environment. If a source checkout or executable has moved, register the new paths and reconnect. |
| A wait returns `working` | Inspect progress with `herdr_codex_read`, then wait again. Set a shorter `timeout` if the client limits each call’s duration. `done` ends the current turn. A `live` terminal can receive another prompt. |

## Testing, updating, and removal

From a source checkout, `npm test` checks MCP initialization, discovery of all eight tools, and error responses. Run `npm run test:herdr` in a Herdr workspace terminal to exercise a real parent/worker relationship and the read, wait, send, and stop operations. The test uses a read-only Codex session and cleans up its terminal. It uses the current checkout as the working directory by default. Set `HERDR_TEST_CWD` to use another project you have already trusted.

```sh
npm test
npm run test:herdr
```

To update a global installation, rerun the GitHub installation command. For a source checkout, run `git pull --ff-only` and `npm test`. Reconnect the server in your MCP client after updating.

To remove the server entry, run `agy mcp remove codex`, substituting your server name if needed. To remove the globally installed command, run `npm uninstall --global herdr-codex-mcp`. Use `hc ls` to see any tasks still running in Core.
