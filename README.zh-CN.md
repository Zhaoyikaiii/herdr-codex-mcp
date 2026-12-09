# Herdr Codex MCP

[English](README.md) · **简体中文**

通过 MCP 把任务交给交互式 Codex，并在 Herdr 的 **Agents** 侧栏查看它的状态。客户端会收到终端地址，可以用这个地址读取屏幕、发送下一条消息或结束会话。下文以 Antigravity CLI（`agy`，使用 Gemini）为例，其他支持 stdio 的 MCP 客户端也可以启动同一条服务命令。

```text
Herdr 工作区终端中的 MCP 客户端
  |
  +-- stdio --> herdr-codex-mcp --> hc run --> Codex 终端
                                                 |
                           Herdr 侧栏 <-- 父终端和状态
```

Herdr 为工作区终端设置 `HC_TERMINAL_ID`。桥接继承这个环境，Herdr Core 将调用方的终端地址记作 Codex 的 `parent`。因此，即使 Codex 没有自己的标签页，也能出现在父项下面。自定义启动脚本如果传入 `--no-parent`，Core 会创建一个独立终端。[Herdr 的父终端与侧栏规则](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md#L130-L159)

## 1. 准备开发机与工作区

在运行项目的机器上安装 Git、Node.js 20 或更高版本、npm、Herdr Core（`hc`）、Codex CLI，以及要调用 MCP 的客户端。以下示例使用开发机的 POSIX shell。[Herdr Core 安装说明](https://github.com/herdrdev/herdr-core#install) · [Antigravity CLI](https://antigravity.google/docs/ide-getting-started/) · [Codex CLI](https://github.com/openai/codex#quickstart)

```sh
curl -fsSL https://releases.herdr.dev/core/install.sh | sh
curl -fsSL https://antigravity.google/cli/install.sh | bash
npm install -g @openai/codex
```

用运行项目的账号检查工具是否可用。交互式 Codex 需要支持 `--no-daemon`。最后一条命令检查 Herdr Core 启动的进程能否找到 Node.js 和 Codex。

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

运行 `codex login` 完成授权，并用 `codex login status` 检查。远端开发可以使用 `codex login --device-auth`，在有浏览器的设备上完成授权。使用 `agy` 时也按其提示登录。[Codex 登录选项](https://developers.openai.com/codex/cli/reference/#codex-login)

打开 Herdr Desktop，选择项目所在的机器和目录，创建或打开一个工作区。本机开发时选择本机。跨机器开发时，例如 Windows 桌面连接 Linux，在 **Settings → Machines** 添加自己的 SSH 主机，然后在该机器上打开工作区。[Herdr Desktop 安装与远端连接](https://github.com/herdrdev/herdr-app#work-on-another-machine)

在这个工作区的项目根目录运行一次 `codex --no-daemon -s read-only`。若出现文件夹信任提示，查看路径并自行选择，回到 Codex 输入框后用 `/quit` 退出。

## 2. 安装并注册 MCP 服务

在开发机上从 GitHub 安装命令行入口，并向客户端注册 stdio 服务。

```sh
npm install --global git+https://github.com/Zhaoyikaiii/herdr-codex-mcp.git
command -v herdr-codex-mcp hc-zed
agy mcp add codex herdr-codex-mcp
agy mcp list
```

`agy mcp add` 会创建或更新名为 `codex` 的条目。要保留已有同名服务，可以换成 `herdr-codex`，在请求 Gemini 时使用对应名字。对使用 `mcpServers` 配置的客户端，也可以合并仓库中的 JSON 示例。`command` 为 `herdr-codex-mcp`，通信使用标准输入输出。[配置文件示例](examples/mcp_config.json) · [Antigravity MCP 配置](https://antigravity.google/docs/mcp/)

**从源码运行**时，可直接注册 Node.js 和脚本的绝对路径。下面的命令从当前 shell 和仓库目录取得路径，也适用于 MCP 客户端与交互式 shell 的 `PATH` 不同的情况。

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

`HC_BIN` 和 `CODEX_BIN` 可显式指定可执行文件，省略时分别使用 `hc` 和 `codex`。已经打开的 `agy` 可以在 `/mcp` 面板选中服务并选择 **Restart**。

## 3. 从 Herdr 验证子任务

在 **Herdr 工作区的项目终端**运行下列命令。`pwd -P` 输出项目的绝对路径，`HC_TERMINAL_ID` 输出父终端地址。`hc get` 可以看到当前终端的 `herdr.space` 和 `herdr.tab` 标签。

```sh
pwd -P
printf '%s\n' "$HC_TERMINAL_ID"
hc get --json "$HC_TERMINAL_ID"
agy
```

在 Gemini 中发送下面这段话。Codex 的 `/status` 命令可用于检查接入，无需生成模型回答。

> 调用 codex 服务的 herdr_codex_start，cwd 使用当前项目的绝对路径，name 用 sidebar-demo，sandbox 用 read-only，prompt 用 /status，wait 用 false。告诉我返回的 terminal 和 parent，并保持终端开启。

- **从 Gemini 看**，返回的 `terminal` 是新终端的地址，`parent` 应等于启动 `agy` 时记录的地址。
- **从 Herdr 看**，展开 Agents 中的 Gemini，点击 Codex 子项可预览终端，再用 **Keep as tab** 保留为单独标签页。
- **从命令行看**，在开发机上执行 `hc get --json sidebar-demo`。交互式 Codex 应有 `state: live` 和 `status.app: codex`。`status.state` 表示当前工作状态。

要验证模型真的接到任务，可以让 Gemini 调用 `herdr_codex_send`，目标用上一步返回的地址，提示词用“只读查看当前仓库，告诉我 README 的一级标题”。随后调用 `herdr_codex_wait` 等待结果。演示结束时用 `herdr_codex_stop` 关闭 `sidebar-demo`。

## 工具与调用顺序

| 工具 | 必填参数 | 行为 |
| --- | --- | --- |
| `herdr_codex_start` | `cwd`、`prompt` | 启动可交互的 Codex 并投递首条消息，返回地址和父终端。默认 `wait=false`。 |
| `herdr_codex_read` | 无 | 传 `target` 返回状态、父终端和屏幕内容。省略时列出 Core 的所有活动终端。 |
| `herdr_codex_wait` | `target` | 返回本轮结束原因和屏幕内容。默认等待 30 秒，`reason=timeout` 表示本次等待结束，任务可能仍在运行。 |
| `herdr_codex_send` | `target`、`prompt` | 继续向同一个 Codex 投递消息，默认等待本轮结果。 |
| `herdr_codex_stop` | `target` | 终止会话并默认移除终端记录，`remove=false` 可保留结束记录。 |
| `codex` | `cwd`、`prompt` | 执行无界面的 `codex exec`，返回回答和 `session_id`。 |
| `codex_reply` | `cwd`、`session_id`、`prompt` | 使用 `codex exec resume` 继续无界面会话。 |
| `codex_review` | `cwd` | 调用 `codex review`。默认检查未提交改动，也可传 `base` 或 `commit`。 |

侧栏工作流使用前五个工具。后三个直接把命令结果返回给 Gemini。`target` 可用终端地址或名称，并行启动时给每个任务取不同的名字。需要人工查看结果时，先读取或保留标签页，再结束会话。

`herdr_codex_start` 和 `codex` 默认使用 `workspace-write`，只读任务可显式指定 `read-only`。它们使用运行账号的 Codex 配置和登录，审批策略为 `never`。可选 `model`、`reasoning_effort` 和 `worktree` 分别选择模型、推理强度和独立 Git 工作树。屏幕读取结果会作为工具响应返回给调用方。

## Zed Agent 集成（`hc-zed`）

本仓库同时提供跨平台命令 `hc-zed`，让在 Zed Agent Terminal Thread 中打开的 `codex` 或 `agy` 会话直接运行在 Herdr Core 中，并同步显示在 Herdr 桌面端（本地和 SSH 远程主机均适用）。

在 Zed 的 `settings.json` 中配置（参见 [examples/zed_settings.json](examples/zed_settings.json)）：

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

请将 `terminal.shell` 保持为 `"system"`，不要把 `terminal.shell` 改写成 `hc` 交互选择器，否则 Zed 注入 `terminal_init_command` 时会与选择器冲突导致终端卡死。

打开 Zed Agent 终端线程时，`hc-zed` 会：

1. 展示单键菜单（`Enter`/`1` 启动 `codex --no-daemon --yolo`，`2` 启动 `agy --dangerously-skip-permissions`，`3` 启动 Herdr 托管 shell，`4` 附加已有终端，`q` 退回普通 shell）。也可以直接运行 `hc-zed codex`、`hc-zed agy`、`hc-zed shell` 或 `hc-zed attach`，或将 `terminal_init_command` 设为 `"hc-zed codex"` / `"hc-zed agy"` 跳过菜单。
2. 读取 `docs.json` 复用当前项目目录对应的 Herdr Space ID（若尚无匹配则生成稳定的 `zed-<hash>`），让同一项目下的会话自动归组到同一个 Space 的不同标签页。
3. 通过 `hc run --bg --keep --no-parent --no-notify --label herdr.space=<id>` 启动会话并立刻 `hc attach` 接回 Zed。由于会话运行在 Herdr 内且携带 `HC_TERMINAL_ID`，在 Zed 里打开的 `agy` 再通过 `herdr-codex-mcp` 派发的 Codex 子任务也会直接挂在该会话下的 **Agents** 侧栏中。

### 从 Herdr 文件链接跳到 Zed

在运行 Herdr Desktop（0.1.17 或更高版本）和 Zed 的电脑上安装本包。打开 Herdr Desktop，选好要使用的布局，再执行以下命令。

```sh
hc-zed install-links
```

在 Herdr 终端里按住 Ctrl 单击 `./src/main.ts:42:3`（macOS 用 Cmd），即可在 Zed 定位到第 42 行、第 3 列。项目已经打开时会复用对应窗口。本机文件、Herdr SSH 主机上的文件，以及带 `#L42` 行号的 `file://` 链接都支持。对于 SSH 项目，处理器使用 Herdr 为这台机器配置的 SSH 目标，并从被点击终端的工作目录解析相对路径。Zed 需要能连接到同一 SSH 目标，远端 Herdr 的 PATH 里需要有 `node`。

安装器会复制内置布局，或更新当前的个人布局，并将 `hc-zed-links` 加到已有链接处理器的末尾。要停用它，从该布局的 `link_handlers` 列表中移除这个名字即可。更新包或移动 Node、Zed 后，重新执行安装命令。需要手动指定命令时，可以用 `ZED_BIN` 或 `HERDR_APP_BIN` 设置对应 CLI 的绝对路径。

## 状态排查

| 现象 | 如何定位和处理 |
| --- | --- |
| Gemini 能用，子任务没有出现在侧栏 | 查看新终端的 `parent`。若为空，在 Herdr 工作区终端启动 `agy`，从 `/mcp` 重新连接服务并新建子任务。自定义启动脚本需保留 `HC_TERMINAL_ID`。 |
| 已有一个独立运行的 Codex | 在同一开发机的 Herdr 终端运行 `hc ls`。按住 Ctrl（macOS 使用 Cmd）点击输出中的终端地址，预览后选 **Keep as tab**，即可把现有会话放进工作区。[Herdr 终端预览](https://github.com/herdrdev/herdr-app#find-your-work) |
| 启动返回 `Initial prompt not sent` | 按返回地址预览终端，或在另一个 shell 中用 `hc attach <地址>` 打开。完成登录或文件夹信任确认，待 Codex 就绪后用 `herdr_codex_send` 向原地址投递任务。`Ctrl+\` 可退出 attach。 |
| 调用时报找不到程序 | 检查 MCP 客户端的 `PATH` 能否找到注册的命令，并用 `hc exec 'command -v node && command -v codex'` 检查 Core 的环境。使用源码时，如果移动了仓库或更换了可执行文件位置，重新注册并重连服务。 |
| 等待返回 `working` | 用 `herdr_codex_read` 查看进度，再次 `wait`。如果客户端有单次调用时限，把 `timeout` 设为更短的秒数。`done` 表示本轮结束，仍为 `live` 的终端可以接收下一条消息。 |

## 测试、更新与移除

在源码目录执行 `npm test` 检查 MCP 初始化、八个工具的发现和错误响应。在 Herdr 工作区终端执行 `npm run test:herdr` 可以验证真实的 Codex 父子关系、读取、等待、继续投递和关闭。测试创建只读终端并在结束后清理。工作目录默认是当前仓库，也可以通过 `HERDR_TEST_CWD` 指向另一个已由你确认信任的项目。

```sh
npm test
npm run test:herdr
```

全局安装的用户可以重新运行 GitHub 安装命令更新，源码用户可运行 `git pull --ff-only` 和 `npm test`，然后在客户端重连服务。移除服务条目可运行 `agy mcp remove codex`（使用自定义服务名时替换它）。若使用全局安装，可用 `npm uninstall --global herdr-codex-mcp` 删除命令。Core 中仍在运行的任务可用 `hc ls` 查看。
