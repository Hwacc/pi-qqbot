# pi-qqbot-plus (Hwacc/pi-qqbot fork)

Source-level fork of `pi-qqbot` v0.2.0 (MIT, github.com/ReachForStar/pi-qqbot), maintained on top of upstream `main`.

- Repo: https://github.com/Hwacc/pi-qqbot (package name `pi-qqbot-plus`, not published to npm)
- Upstream: `git remote add upstream https://github.com/ReachForStar/pi-qqbot.git`
- Build/test: `npm install && npm run verify` (`typecheck` + `vitest` + `tsc` build to `dist/`)
- Install locally: clone → `npm ci` → `npm pack` → `npm install -g ./pi-qqbot-plus-*.tgz`. (`npm pack` runs `prepack` → `tsc` build; `dist/` is not committed — build it with `npm run build` or `npm pack`.) Direct `npm install -g github:Hwacc/pi-qqbot` is not the supported path (npm's git-dependency prepare/rebuild step failed in testing).
- Windows: Node >=22 + Git + npm. Same clone → `npm ci` → `npm run build` → `npm pack` → `npm install -g .\pi-qqbot-plus-*.tgz` steps work (pure JS, no native build). `npm test` is POSIX-oriented (upstream CI only runs ubuntu/macos), so skip `npm run verify` on Windows. `pi-qqbot install` self-start is unsupported on Windows — use `windows/run-qqbot.ps1` with Task Scheduler / Startup.

## Changes over upstream (all in `src/`)

- `src/agent.ts`: headless QQ sessions explicitly load built-in MCP/codemode/tool_search; third-party and local Pi extensions (subagents, permission system, doc reader, document tools, the `pi-permission-guard` link, ...) are declared per deployment through the `extensions` config field (`additionalExtensionPaths: config.extensions ?? []`), so the repo carries no hardcoded plugin paths; calls `session.bindExtensions({ uiContext })` so extension prompts reach QQ.
- `src/config.ts`: `extensions?: string[]` — extra Pi extensions to load in QQ sessions: file/dir paths (`~/` expanded), `npm:`/`git:` sources, or bare npm package names resolved against `<agentDir>/npm/node_modules` via `resolveExtensionPaths`; validated as a string list.
- `src/qq-interactions.ts` (new): generic QQ interaction broker — Markdown cards, inline keyboard callbacks (`action.type = 1`), approval prompts, delay/snooze, custom delay, generic `sendCard`, text fallback; `ctx.ui.notify` forwards `info` messages to QQ as text (warning/error keep the `⚠️ ` prefix).
- `extensions/progress-notice.ts` (optional Pi extension, listed in deployment `extensions`): at most one aggregated progress message per `progressHeartbeatSec` (config field, default 60s; `0` disables; also settable via `PI_QQBOT_PROGRESS_HEARTBEAT_SEC`) — window actions like `⏳ 已运行 2 分钟 · 2 轮 / 3 次工具\n最近：edit · src/config.ts（2 处）；grep · “extensions” src`, or `⏳ 仍在处理…\n正在执行：powershell · …` when nothing finished in the window. When progress notices are enabled it also posts `⏳ 已开始处理` after a 3s start delay (suppressed if the run settles sooner, and skipped in group chats where the gateway already sends a receipt). No per-turn or end messages; the final answer and `toolDisplay` summary cover completion.
- `src/gateway.ts`: QQ Markdown + button support, `interaction` event handling (`qqcmd:` commands, `qqappr:` approvals with stale-callback notice and logging), proactive trigger directory (`stateDir/proactive/*.json`), card replies from commands, `dropTurn` on `/new`/`/resume`/eviction, and turn subscriptions that stay attached to the backend for its whole life (so replies after a watchdog abort or after queued follow-ups still get delivered); sink target is refreshed per message.
- `src/commands.ts`: `/help`, `/status`, `/sessions` return interactive cards with buttons (text fallback kept).
- `src/sink.ts`: `TargetableSink.setTarget` (streaming reopens the stream on a new target).
- `src/binder.ts`: per-run tool tally resets after `settled` so a reused binder starts each round from zero.
- `src/bash-guard.ts` (new, loaded as an inline extension in headless sessions): adds `DEFAULT_BASH_TIMEOUT_SEC` (600s) to bash calls without a timeout, and blocks timeout-less commands that recursively scan all of `$HOME` (`find ~`, `du ~/*`, `grep -r ~`, ...) because macOS TCC-protected folders (`~/Library/Mobile Documents`, `~/Library/Photos`, `~/Music/Music`) make `readdir` hang forever in headless processes. Commands scoped to a subdirectory, with `-prune`/`--exclude`, or with an explicit timeout are allowed.
- `src/main.ts`: idle-session sweep also drops the peer's turn.
- `src/service/pid.ts`: Windows support — `processIdentity` uses `process.kill(pid, 0)` + CIM (`Get-CimInstance Win32_Process`) instead of POSIX `ps`, so `status`/`stop`/`restart` and the single-instance lock work on Windows. `isRecordedProcessAlive` tolerates an empty current command line.
- `windows/`: Windows deployment helpers, verified on a Windows host. `install-startup.ps1` copies `run-qqbot.ps1`, `start-gateway.cmd` and `restart-gateway.ps1` to `~/.pi/qqbot/` plus `extensions/*.ts` to `~/.pi/qqbot/extensions/`, and the `pi-qqbot-gateway.vbs` logon launcher to the Startup folder (seeds `pi-qqbot.json` from `pi-qqbot.example.windows.json` when missing); `restart-gateway.ps1` stops the PID in `state/bot.pid`, relaunches via the Startup VBS and waits for `gateway READY` in `gateway.log`, logging to `restart-gateway.log`; `store-secret.ps1` stores the AppSecret DPAPI-encrypted for the current user and `run-qqbot.ps1` reads it into `QQBOT_SECRET` when unset. Runtime chain: Startup VBS → `start-gateway.cmd` → `run-qqbot.ps1` → `pi-qqbot run`, appending output to `~/.pi/qqbot/gateway.log`.

## Important

- Not affiliated with upstream; review before deploying.
- Keep secrets out of the repo: configure `QQBOT_APPID` / `QQBOT_SECRET` via environment variables or the Windows DPAPI script.
- Verify PowerShell permission gating on the target machine; the `shellTools` mapping may need adjustment for the installed Pi version.
