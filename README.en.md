<div align="center">

# Agent Dashboard

**A local dashboard for the AI coding agent sessions running on your Mac — see them all on one screen, click one and use its real terminal**

Claude Code · Codex · zero dependencies · everything stays on your machine (the only outside call is a once-a-day check for a new version number)

[한국어](README.md) · **English**

[![test](https://github.com/Yun7420/agent-dashboard/actions/workflows/test.yml/badge.svg)](https://github.com/Yun7420/agent-dashboard/actions/workflows/test.yml)

</div>

> I built this because I needed it while running many AI coding sessions at once, and I built it **together with an AI coding agent (Claude Code)**. I use it every day and keep improving it.
>
> ⚠️ **This is a personal, experimental tool.** It types into your AI sessions, so please read [Security](#security) first and use it at your own judgment. Features and structure may change without notice.
>

**Roadmap** — ✅ Stage 1: vanilla JS, built fast and used for real · ✅ Stage 2: split files · clean up (two trimming passes), still zero dependencies · ✅ released on npm (npx) · 🔄 Now: daily use and 0.1.x fixes

![Demo — opening a session's terminal from the org chart, switching to another session's approval question from the left list, history search, the read window and the ⋯ menu](https://raw.githubusercontent.com/Yun7420/agent-dashboard/main/docs/images/demo-en.gif)

![Overview — the session list on the left (Active · Ended), the org chart (icon cards · status dots · padlocks · message counts between sessions), status chips at top left · legend with usage limits at bottom left · an "Auto mem" tag on each session](https://raw.githubusercontent.com/Yun7420/agent-dashboard/main/docs/images/overview-en.png)

<sub>Project and session names in the screenshots are sample data from demo mode.</sub>

---

## Why

When you run several AI coding sessions at once, the bottleneck is no longer the AI — it's **you**.

- Terminals are scattered everywhere, so you have to open each one to see **which session is still working**
- A session asks "Can I run this command?" and you find it **stuck for 20+ minutes** much later
- Sessions send instructions to each other, but you can't see **who asked whom to do what**

Agent Dashboard puts all of this on one screen.

## Features

| | Feature | Description |
|---|---|---|
| 👀 | **Live status** | Working · **background task** · idle · **needs approval** · ended, plus the current tool |
| 🗺️ | **Org chart** | This Mac → tool → project → session → subagent. Messages between sessions are **gray arrows** (count + last message) |
| 💬 | **Terminal window · approve** | Click a tmux session and its **real terminal screen** opens — type, approve and run `/` commands exactly as you would in the terminal. Paste a screenshot or file and its path is typed in |
| 📖 | **Read window** | Sessions outside tmux and ended ones show their prompts and answers, nicely rendered |
| ⌨️ | **Shortcuts** | `j`/`k` move between sessions · `g` open · `/` search everything · `+` `-` `0` zoom and recenter the org chart |
| ♻️ | **Restore** | Reopen ended sessions in tmux — all at once after a Mac restart (`restore`), or one at a time with "Reopen" in the Ended tab of the list on the left |
| 📂 | **Open the folder** | Click a project box to open that folder in VS Code · Cursor or reveal it in Finder — no hunting for the folder when you want to check what changed |
| ✕ | **End** | End a finished session from the dashboard (with confirmation) — its log stays, so you can reopen it |
| 🧠 | **Model · usage** | Start sessions on Fable · Opus · Sonnet · Haiku, context usage, Claude account 5-hour/weekly limits (what is left) |
| 🔔 | **Notifications** | Alert when approval is needed or a task over 1 minute finishes — **macOS notifications that arrive even with the tab closed** (choose a sound), or browser notifications when not on macOS; pending approvals in the tab title |
| 🔒 | **Session lock (optional)** | Block a chosen session's conversation and controls with a password — enforced by the server (content, commands), one password, each session unlocks separately for 20 minutes |
| 🛡️ | **Local-only security** | 127.0.0.1 only, Host/Origin checks, a secret token generated per machine (`~/.agent-dashboard/token`), no framing (clickjacking), path checks for uploaded files and folders |

![Terminal window — the real tmux screen floating over the org chart beside the session list, with that session's CPU · memory in its header](https://raw.githubusercontent.com/Yun7420/agent-dashboard/main/docs/images/session-panel-en.png)

![Split terminal windows — five on a page (the first one tall on the left), ＋ on the right to open more, ⌄ below for the next page (1/2)](https://raw.githubusercontent.com/Yun7420/agent-dashboard/main/docs/images/split-en.png)

![Needs approval — click the session, read the command in the terminal window and answer right there](https://raw.githubusercontent.com/Yun7420/agent-dashboard/main/docs/images/approval-en.png)

<img src="https://raw.githubusercontent.com/Yun7420/agent-dashboard/main/docs/images/narrow-drawer-en.png" width="300" alt="Narrow screen (390px) — the list drawer opened with ☰, showing the Ended tab and "Reopen"">

## Getting started

### Requirements

You need: **macOS · Node 18+ · tmux · Claude Code**. If something is missing the server still starts and explains it in the startup log and the environment check. The exception is Node older than 18: it explains and does not start (on end-of-life versions — 18 · 20 and all odd versions such as 23 — it prints one line recommending an even LTS (22 · 24 …) and starts anyway). Without tmux it's view-only and the New session · Restore · Close buttons are disabled (hover to see why). If there are no Claude Code transcripts yet, the list shows how to get started.

| | Required | Install |
|---|---|---|
| macOS | yes | Linux is experimental (tests only, in CI); Windows is not supported — see [Supported environment and limits](#supported-environment-and-limits) |
| Node.js 18+ | yes | `brew install node` |
| Claude Code | yes | latest recommended — `brew upgrade claude-code` |
| tmux | for the terminal window and ending sessions | `brew install tmux` (without it, view-only) |

### Run — commands at a glance

Pick one way to use it. **npx** runs it without installing, **install** gives you the short `agent-dashboard` command and autostart, **repo** is for reading the code.

```bash
npm i -g @yun7420/agent-dashboard                                    # to install (once)
git clone https://github.com/Yun7420/agent-dashboard.git && cd agent-dashboard   # to use the repo (once — run its commands in that folder)
```

| What you want | With npx | Installed | From the repo (git) |
|---|---|---|---|
| Start | `npx @yun7420/agent-dashboard` | `agent-dashboard` | `npm start` |
| Stop | Ctrl+C in the terminal that started it | Ctrl+C in that terminal · with autostart, `agent-dashboard autostart off` | Ctrl+C in that terminal · with autostart, `node bin/agent-dashboard.mjs autostart off` |
| Log in again (missed the link · after 7 days · another browser) | `npx @yun7420/agent-dashboard open` | `agent-dashboard open` | `node bin/agent-dashboard.mjs open` |
| Update | Stop it, then `npx @yun7420/agent-dashboard@latest` | `npm i -g @yun7420/agent-dashboard@latest`, then restart · with autostart, follow with `agent-dashboard autostart on` | `git pull`, then restart · with autostart, `git pull && node bin/agent-dashboard.mjs autostart on` |
| Restore sessions after restarting the Mac | `npx @yun7420/agent-dashboard restore` | `agent-dashboard restore` | `node bin/agent-dashboard.mjs restore` |
| Start automatically at login (macOS) | Not available — the npx cache can be cleared, so install it | `agent-dashboard autostart on` | `node bin/agent-dashboard.mjs autostart on` |
| Use another port | `PORT=4600 npx @yun7420/agent-dashboard` | `PORT=4600 agent-dashboard` | `PORT=4600 npm start` |

- Leave the terminal that started it running while you use the dashboard (a cursor that seems stuck is normal) — press **Ctrl+C** there to stop it.
- If you started it on another port, put the same `PORT=` in front of `open` too (the startup log and on-screen hints already include it).
- Why npx updates use `@latest`: without a version, npx may start the copy it cached earlier.
- `agent-dashboard` on npm (without the scope) is an unrelated package. Always use `@yun7420/agent-dashboard`.
> **Good to know** — shutting down or restarting the Mac stops tmux and every Claude session inside it.
> The conversations are saved, so one `restore` line (or the Ended tab of the list on the left of the dashboard) brings the same conversations back → [After restarting the Mac](#after-restarting-the-mac)

### What is "login"?

- It isn't a username or password. It's a mark that says **"this browser belongs to the owner of this Mac"**.
- Why it's needed: so other sites open in your browser can't secretly send requests to this dashboard and type commands into your Claude sessions.
- Started from a terminal, it opens a logged-in browser for you (turn that off with `--no-open` or `DASHBOARD_NO_OPEN=1`). If nothing opens, click the login link printed in the terminal.
- **10 minutes** = how long the login link works (once only), **7 days** = how long a logged-in browser is remembered. After that, run the "Log in again" command from the table (details under "Security").

You can also run `node bin/agent-dashboard.mjs` (see `--help`); it's the same as the `agent-dashboard` command you get from npm.

On first launch you'll see an **environment check** and a short guide, with fixes for anything missing (open it again with **⋯ → Help** in the top right).

The **UI language** follows your browser at first (Korean for Korean, English otherwise); pick 한국어 · English under **⋯ → Display → Language**. The choice also applies to terminal logs, macOS notifications and the status line.

There is one **color scheme**: black, gray and white. Color is used only for status (needs approval · working · success) and tool marks. Body text contrast is about 13:1, secondary text 4.5:1 or more.

**Seasonal background** (off by default): pick spring petals, summer rain, autumn leaves or winter snow under **⋯ → Season**, and they drift faintly behind the org chart and the terminal window only. It pauses when the tab is hidden or macOS Reduce Motion is on.

### Keep it running (recommended)

**Start on login (macOS)**: the commands are in the "Start automatically at login" row of the table above — a login item (LaunchAgent) keeps the server running and restarts it 10 seconds after it stops.

- Turn off · check: `agent-dashboard autostart off` · `agent-dashboard autostart status` (on or off, which node it points to, last exit code). Logs go to `~/.agent-dashboard/autostart.log` (readable only by you; over 5 MB it moves to `.1` on `autostart on`). If another dashboard already holds the port, it retries every 5 minutes.
- It can't be set up from npx — the npx cache can be cleared, so the path may be gone after a reboot. If Node lives in a version folder (nvm, fnm), run `autostart on` again after switching Node.
- If the repo is under Documents, Desktop, Downloads (or iCloud Drive), macOS asks once for permission to access that folder — the server doesn't start until you allow it (if you don't see the prompt: System Settings → Privacy & Security → Files and Folders). If `autostart status` says the server is not answering yet, check this first.
- It stores the PATH you had when turning it on, so it finds tmux and claude. If a dashboard is already running (e.g. the tmux runner below) it only warns — use one or the other. On Linux it only prints an example systemd unit.

Or run it inside tmux with the auto-restart runner; if the server stops it comes back after 2 seconds. Logs go to `~/.agent-dashboard/server.log` (readable only by you).

```bash
tmux new -d -s dashboard -c <repo path> node bin/agent-dashboard.mjs run   # the runner
tmux respawn-pane -k -t dashboard     # restart after editing code (sending Ctrl+C would kill the tmux session too)
```

- `run` widens the restart delay to 30 seconds after 5 exits within a minute, and stops instead of restarting when the port is already in use. On Ctrl+C (SIGINT) or SIGTERM it stops the server too.
- Without the repo: `tmux new -d -s dashboard npx @yun7420/agent-dashboard run` (`agent-dashboard run` if installed).

### After restarting the Mac

**What stops**: tmux and every Claude session inside it (and the dashboard too, unless autostart is on). **What stays**: the conversations, plus the list of tmux Claude sessions the dashboard kept saving while it ran (`~/.agent-dashboard/restore.json` — name · folder · session ID). So the same conversations can be reopened (`--resume`).

- **The dashboard**: with autostart on, it starts when you log in. Otherwise use "Start" from the table.
- **All at once**: the **"N sessions were open before the restart"** box at the top of the list on the left (if you folded the list, its unfold button gets a dot) has a **"Reopen all"** button (only ones not running now) — or the "Restore sessions" line from the table (`… restore`). The command also starts a dashboard with the `run` runner if none is running (sessions only if autostart is on or one is already running).
- **One at a time**: **"Reopen"** on each session in the **"Ended"** tab of the list on the left. On narrow screens, open the list with ☰ — the box and the tab are in the same place.

It only starts things and never stops anything. Sessions that are already running aren't started again. Sessions follow your default model; only ones you picked explicitly (e.g. Sonnet) keep it. Conversations older than 30 days are cleaned up by Claude Code and can't be resumed.

Even without a restart, if sessions stopped unexpectedly, open the **Ended tab** of the list on the left. Sessions that ended in the last 24 hours come first, followed by every older Claude session whose log is still there (up to 30 days, including ones started outside tmux; the number on the tab counts only the last 24 hours), and **"Reopen"** resumes the same conversation in tmux. ✕ only hides a session from this browser's list. A view-only session started outside tmux shows a "Reopen" button at the bottom when you open it (it turns on once you close the original).
- Sessions that are running now or were just reopened have no button (no duplicates).
- If the folder trust prompt appears, the dashboard doesn't answer it for you; it only tells you "trust confirmation needed".
- The list lives in `~/.agent-dashboard/recent.json` (readable only by you). The page sends only the session ID; folders and names come only from the server's saved list.

### What's in the data folder

Everything the dashboard writes lives in `~/.agent-dashboard/` (it never writes into the repo or package folder). The folder is yours only (700) and the files are readable only by you (600).

| Name | What | Mode |
|---|---|---|
| `token` | secret token. Delete it and restart to get a new one | 600 |
| `demo-token` | token for demo mode only | 600 |
| `server.log` | server output written by the runner (`run`). Over 5MB it is rotated once to `server.log.1` (the previous one is dropped). Request URLs are logged as paths only (no token or search text) | 600 |
| `autostart.log` | server output written by autostart. Over 5MB it moves to `autostart.log.1` when you run `autostart on` | 600 |
| `restore.json` · `restore-prev.json` | restore-after-reboot lists (now · before the reboot) | 600 |
| `recent.json` | sessions from the last 7 days, for "Reopen" | 600 |
| `update-check.json` | new-version check result (when it last asked · the latest version number — so it asks only once a day) | 600 |
| `notify.json` | notification settings | 600 |
| `settings.json` | language of the terminal log, macOS notifications and status line (picked in Display settings) | 600 |
| `lock.json` | session-lock password (scrypt only, never the original) · list of locked sessions | 600 |
| `settings.backup.<time>.json` · `statusline-original.json` | backup of `~/.claude/settings.json` before turning on usage limits (latest 5 kept) · your original status line | 600 |
| `bin/statusline.mjs` | copy of the usage-limit status-line bridge | folder 700 · file 600 |
| `status/` | values the bridge writes per session (old ones are cleaned up) | folder 700 · files 600 |
| `limits/` | old account limit history (no longer written — deleted after 30 days) | folder 700 · files 600 |
| `uploads/` | files pasted into the terminal window (per day, deleted after 14 days) | folder 700 · files 600 |

### Updating

The commands are in the "Update" row of [commands at a glance](#run--commands-at-a-glance). When a new version is out, a startup log line and the "Version" row of the environment check show the right command for how you run it.

### Stopping and uninstalling

1. **Stop the server** — if you started it with `npm start` or `npx`, press Ctrl+C in that terminal. If you used the runner (`run`), press Ctrl+C in its window (the server stops too). To stop the whole tmux `dashboard` session: `tmux kill-session -t dashboard`.
2. **Turn off usage limits** — if it's on, do this **before deleting anything**: hover the limits in the legend's Claude Code item → switch off **Show usage limits** at the bottom of the popup. This puts the status line in `~/.claude/settings.json` back the way it was.
3. **Delete the data folder** — `rm -rf ~/.agent-dashboard`
4. If you cloned the repo, delete that folder and you're done. If you installed it, `npm uninstall -g @yun7420/agent-dashboard`.

> ⚠️ If you jump to step 3 with usage limits still on, `~/.claude/settings.json` keeps a status-line entry that runs `~/.agent-dashboard/bin/statusline.mjs`. That file is gone, so the status line in your Claude sessions goes blank or shows an error. Start the dashboard again and do step 2, or remove `statusLine` from settings.json yourself.

## To use the terminal window: start sessions in tmux

A session already running in a terminal has no official way to receive input from outside. The terminal window **attaches to tmux** to receive the screen and send keys, so **only sessions started inside tmux** can be opened as a terminal or ended. Other sessions are view-only. Sessions started with **+ New task** open inside tmux automatically.

```
[Terminal app] ─┐
                ├─▶ [tmux] ── input ──▶ AI session
[Dashboard] ────┘   (manages the input channel)
```

- **New session** — use the **+ New task** button in the dashboard (folder · name · model · first prompt); it opens inside tmux automatically.
- **Plain terminal** — choose "Terminal" in **+ New task**, or press **+ New terminal** in "Choose a session": your login shell (zsh, etc.) opens in your home folder, inside tmux. It keeps running when you close the window, reload the page or restart the dashboard, and ends only with ⋯ → End (a command running in it stops too). Only terminals opened from the dashboard are listed. If you start `claude` or `codex` inside one, it shows as that one session and turns back into the terminal when it ends. The status is Working while a command runs; terminals are left out of finish notifications, restore after a restart, search and Today's work. The dashboard does not store what you type or the screen, but the shell's own history (`~/.zsh_history`, etc.) is kept as usual
- **Move an existing session** — `/exit` in that session, then in a **regular shell**:
  ```bash
  cd <folder where the session started> && tmux new -s name claude --resume <session-id>
  ```
  The conversation continues. You can also close the original, open the session in the dashboard and press "Reopen" at the bottom.
- **tmux basics** — detach with `Ctrl+b` → `d` (the session keeps running) · reattach with `tmux attach -t name` (copy the exact command from ⋯ → “Session info”)
- ⚠️ Run screen-taking commands like `tmux new …` **one per terminal tab**. If you paste several lines at once, the second line goes into the first session's input. To start several from one tab, use `tmux new -d …`.

## Using the screen

<details open>
<summary><b>Org chart — the first screen</b></summary>

- The whole screen below the header is one **org chart**, with two groups floating over it: status chips at top left · legend with usage limits at bottom left
- **Click a session node to open it** — tmux sessions open as a terminal window, the rest in the read window ([below](#session-window))
- Controls: drag to pan · **wheel (two-finger scroll), trackpad pinch or keys `+` · `-` to zoom** (the wheel stops at 0.75×) · **Recenter (key `0`)** = put the chosen session in the middle at 1×, or fit everything when nothing is chosen · double-click to fit. Fitting never shrinks node text below 12px (if it overflows, the chosen session stays in view and you drag for the rest)
- **Hover a session card** for its status name, CPU, memory, how much of the context window is used ("Context 33% · 331K / 1M tokens") and its lock. Codex context is counted from the token counts in its transcript (token_count); before there is any data (e.g. before the first answer) it is left out. The **padlock** at the bottom right is closed for a locked session, open for one that is not locked or is unlocked for now
- Yellow line = the path down to a working session, gray line = the rest, **gray dashed arrow = messages between sessions**. When two sessions wrote to each other, one line carries both counts, like "→ 9 · ← 12", and a glowing dot flies along it once when a new message arrives. New session nodes grow slightly into focus, and ended ones fade out where they were — each plays once, and none of it plays with reduced motion
- **Status dot** at the top right of each session card: idle = gray · working = yellow · background = yellow with a hollow dot · **needs approval = red**. Only a session that needs approval gets a red border
- **Click a project box** to open that folder in **VS Code · Cursor, or reveal it in Finder** (only installed apps are shown; only folders of listed sessions can be opened)
- Subagents: all running ones, finished ones folded into one **"N done"** box (click to expand)
- **Rules this session reads**: click the **Auto mem** tag at the top center of a Claude Code session card on the chart (always there · a locked session asks for the password first) → the files Claude Code recorded reading at start (~/.claude/CLAUDE.md · project CLAUDE.md · imported files · MEMORY.md …) and the subfolder CLAUDE.md files it read while working. One row per file: name · folder (shortened when long) · kind · estimated tokens · last edited (colored when old or **changed since read**). Click a row to unfold the first 40 lines of the file below it (secret-looking values — tokens · keys · passwords — are hidden); ↗ opens it in the editor picked at the top of the window (the same apps as folder opening · remembered). If there is no record yet, it shows an estimate from the documented rules. View only — run `/context` in that session for exact tokens. Claude Code sessions only. Other tags: "Rules n" on the Claude Code box is the number of your own rule files, a folder box shows its CLAUDE.md token estimate, and a session's Auto mem tag changes color when its memory was edited after it was read. Every tag opens the same window.
</details>

<details open>
<summary><b>Session list</b></summary>

- On portrait tablets and phones (860px or less) a thin strip on the left shows status dots + initials, and the **☰ button** at its top opens the list over the org chart (closes on outside tap, Esc or picking a session). On wide screens the list is always on the left; the ‹ button on its edge folds it to a thin strip (this browser remembers)
- List tabs **Active N** · **Ended N** — the Ended tab shows sessions that ended in the last 24 hours, then older Claude sessions (up to 30 days) — both with "Reopen". The number counts only the last 24 hours; your tab is remembered
- Drag cards to change their order — the org chart follows the same order, and this browser remembers it
- Card: name · status + one faint line (folder · time). Tags only when not the default ("View only" outside tmux · another account · another tmux server)
- ✕ — end the session (with confirmation) / hide an ended session from the list
</details>

<a id="session-window"></a>
<details open>
<summary><b>Session window — terminal · read</b></summary>

- **Terminal window** (sessions started in tmux): the session's real tmux screen. Keys go straight through, so typing, approving, stopping (Esc), `/` commands and `/model` all work as they do in the terminal
  - **Esc goes to the session** — close the window with ⋯ → Close this window or by clicking outside it. While the session is **working you have to press it twice within 2 seconds** (the first press only shows a note), so you don't stop a task by accident
  - Pasting (⌘V) goes in as one piece (up to 64KB at a time). Paste a **screenshot or file** and it is saved to `~/.agent-dashboard/uploads/` on this Mac and its path is typed into the terminal (up to 25MB)
  - The size follows the window. If the same session is also attached in another terminal, it follows that size; with two tabs open, the last one you used. A dropped connection reattaches by itself
  - **Split view** — add sessions one at a time with the + (Add session) at the right of the window, up to five on a page. Open more and a new page appears; ⌄ below the windows goes to the next one and ⌃ above them to the previous one (the number at the bottom, like 1/2, is where you are). Only the page you are looking at is connected, and sessions on the other pages keep running. “+ New task” and “+ New terminal” at the bottom of that picker start a new one in that spot. With three, the first window stays tall on the left; the fourth goes below it. With five, the first is tall on the left again and the other four sit two by two on the right. Drag the gap between windows to change their widths, and double-click it to go back to the original widths (with the gap focused, ← → work too). Drag a window by its header onto another to swap the two; with three or five, ⋯ → Make tall does it too. ⋯ → Close this window closes one and the rest fill the space; Close all, or a click on the blurred area outside, closes them together (the sessions keep running). Only the window you clicked (bright border) gets your keys, and this browser remembers which sessions were open together, the page you were on and the widths you set. The list on the left stays visible: the session in the window you clicked is bright, the others open with it are dim, and clicking another session's card puts it in the window you clicked, or takes you to its page if it is already open there. Ended and view-only sessions open in a reading window on top; close it and your windows are still there. Locked sessions ask for the password first, and narrow screens show one
  - Closing a pane or the window leaves the session running
- **Read window** (sessions outside tmux · ended sessions · search results): past prompts and answers, with "Show earlier" at the top. A faint label above each prompt says who sent it — "You" for yours, "↙ sender" for a message from another session (SendMessage)
  - View-only and ended sessions have **"Reopen"** at the bottom. For a running one the button turns on once you close it in its original terminal; once reopened, this window turns into the terminal
  - Answers render **bold** · `code` · headings · **tables** (`| head |` + `|---|`) · **lists** (`-` · `1.`, one nesting level) · **quotes** (`>`) · **code blocks** (fenced with three backticks). Wide tables and long code scroll horizontally inside the block. The **copy button** at the top right of a code block copies just the code, without the backticks or language name (on wide screens it shows on hover or focus; on touch or narrow screens it is always visible).
- Both windows have the name, that session's **CPU · memory**, ⋯ (session info · lock this session · end session) in the header. Close a terminal window from ⋯, the reading window with ✕
- **Rename**: ⋯ → ⓘ session info, edit the name field at the top and press **Save** → the dashboard sends `/rename <new name>` to that session, renaming it in Claude Code itself (the terminal, remote-control and the `/resume` list show the same name; it applies right away, even mid-turn). Up to 60 characters; line breaks and control characters are rejected. Sessions that message this one by name (SendMessage) may lose the connection. Only Claude Code sessions started in tmux and terminals opened from the dashboard (others are read-only); a locked session must be unlocked first
</details>

<details open>
<summary><b>Search · today's work · shortcuts</b></summary>

- **Search all history**: type straight into the **search bar** at the top center (or press `/`; 🔍 on narrow screens) and matches from prompts and answers across all sessions drop down below it → pick one with `↑`/`↓` and `Enter` (or click) to open that session in the read window with the same query. `Esc` once closes the list, twice clears the bar
- **What I did today**: ⋯ at the top right → Today's work → per session: prompts, edited files, command count, **commit titles** and **tokens** (total · excluding cache; tap the dotted underline or hover for input · output · cache read · cache write · subagents, plus a daily total) (today · yesterday · any date), with **copy as Markdown** for a work log (Claude Code and Codex transcripts; no edited files for Codex). Each response is counted once, and tokens are never converted to money (pricing differs by plan)
- **Keyboard shortcuts** (also under ⋯ → Help)

  | Key | Action |
  |---|---|
  | `j` / `k` | Next / previous session (in the order shown, stops at the ends) |
  | `g` · `Enter` | Open the chosen session |
  | `/` | Search all history |
  | `+` · `=` · `-` | Zoom the org chart in · out |
  | `0` | Recenter the org chart (the chosen session in the middle, or fit everything) |
  | `Tab` → `Enter` · `Space` | Move to an org chart node and open it |
  | `Esc` | Close popups · the list · the read window (in the terminal window it goes to the session) |

  Shortcuts are off while typing, during Korean IME composition, with Ctrl/⌘/Alt, on key repeat, and while a window is open.
</details>

<details open>
<summary><b>Header — approval · limits · ⋯ menu</b></summary>

- "Needs approval N" (hidden at 0, click to open the first waiting session) · CPU · memory · search bar · + New task (run an agent) · ⋯ (today's work · notifications · display · help)
- **Needs approval**: click that session and answer in the terminal window. Your answer grants a real permission, so **check the command or file first.**
- Two groups float over the org chart, like a map app: **status chips at top left** ("● Needs approval 0 · ● Working 2 · ● Idle 6 · ● Ended 2"; click one to open the first session in that state — Ended opens the Ended tab of the list; dimmed at 0), and **the kinds legend with usage limits at bottom left**. Narrow screens (860 or less, phones) use the same places.
- Account usage limits sit inside the **Claude Code** item of the bottom-left legend as "· 5h 68% left · Weekly 79% left" (amber at 40% left or less, red at 15% or less). When the screen is too narrow, the legend shrinks first to "C 68% · 79%" (▾ — tap or hover for the full popup), and the status chips keep only dots and numbers.
- The connection shows only when it drops
- ⋯ → Notifications: notification settings (approval needed · task over 1 minute finished) — one on/off switch · sound · test notification. On macOS the server sends macOS notifications (even with the tab closed); elsewhere (Linux etc.) the same switch turns on browser notifications (while this tab is open). Only one route is used, so you never get two. The same session and reason alerts at most once a minute, and simultaneous alerts are merged into one. Settings live in `~/.agent-dashboard/notify.json` (readable only by you). macOS notifications may need notification permission for Script Editor (or Terminal)
</details>

## Model · usage

- **CPU · memory** — the header chip "CPU 23/100% · Memory 13.7/16GB" is the whole computer (all cores = 100%; memory counted like Activity Monitor's "Memory Used", colored when memory pressure is warning or critical). Each session's values are always shown on one line of its session card, "35% · 480MB" (the session plus child processes such as tests, builds and dev servers; one core = 100%). When heavy (above 80% CPU or 1.5GB twice in a row) that number is highlighted, and it goes back after two readings below 60% · 1.2GB. The same values are in the session window header; hover them for the number of child processes and the heaviest one (program name only)
- **Model** — choose in + New task (the New task window). For a running session, use `/model` in the terminal window (Claude Code may also save your pick as the default model).
  - You pick a family (Fable · Opus …) and the dashboard sends the **full name** of the version shown in the select (e.g. `Opus 5.6`) — Claude Code's own alias `opus` can keep pointing at the previous version for a while after a new model comes out. New versions arrive with dashboard updates. The family list is read automatically from Claude Code's `claude --help` (again when the Claude Code version changes) — if it can't be read, the default list is used and the environment check says so.
- **Account usage limits (5-hour · weekly)** — turn on and off with the **Show usage limits** switch in the Claude Code item of the legend. Only the first time you turn it on, a line "Connects a status line in Claude settings (~/.claude/settings.json) · turning it off restores it" and a **Connect** button appear; once connected, that browser turns it on directly. Turning off happens right away, with no confirmation, and restores your original status line. Claude Code only passes this to the status line, so turning it on registers a status line (`bin/statusline.mjs`) in `~/.claude/settings.json`.
  - Every Claude session gets one line at the bottom: `model · context % · 5-hour limit %` (if you already had a status line, it keeps showing yours).
  - Your previous settings are backed up to `~/.agent-dashboard/` and **restored exactly** when you turn it off. While on, context usage becomes exact instead of estimated.
  - When turned on, the status-line script is copied to `~/.agent-dashboard/bin/statusline.mjs` and that path is registered (so moving or deleting the dashboard folder doesn't break your status line). A newer version refreshes the copy automatically, and an older registration is switched to the new path. If the node or copy path contains a quote, `$`, `` ` `` or `\`, it refuses to turn on and tells you why.
  - The status line is registered with the node path at the time you turned it on (with Homebrew, `…/Cellar/node/<version>/…`). Upgrading node can remove that path and stop the limit readings. The environment check's "usage limits" row shows the status line's node path and version, and warns if it can't run. Restarting the dashboard switches it to the current node.
  - If `~/.claude/settings.json` is a **symlink** (e.g. to your dotfiles), on/off is refused with "the settings file is a link" so the real file it points to isn't edited behind your back. Register it in the linked file yourself in that case.
  - While on, hover the limits in the legend (tap them on touch screens) to open, just above the legend, **what is left and when it resets** per window ("5h: 68% left · resets in 4h 27m", or "resets Sun, Nov 22" when more than a day away) with a bar, plus the as-of time and the **Show usage limits** switch (on). No history is recorded any more (old `~/.agent-dashboard/limits/` files are deleted after 30 days).

## Session lock (optional)

When you show your screen to others or step away, block a session's conversation and controls in the dashboard. It's a screen against screen sharing and people looking over your shoulder, enforced by the server rather than just hidden on screen.

- **How to use**: open the session, then ⋯ → **Lock this session**. The first time, set a lock password (at least 8 characters, twice). Locked sessions get a padlock on their card and node, and clicking one shows a password window first. The right password unlocks **that session only, in that browser only, for 20 minutes** ("Lock now" in ⋯ locks it right away), then it locks again. There's one password, but unlocking is per session — opening another locked session asks again (unlocked ones show an open padlock on their card and node; "Lock all now" in the Locked sessions list locks them all at once). To remove one from the list, use "Locked sessions" in ⋯ → Display and enter the password
- **What it protects** (enforced by the 4545 server): conversation history · terminal screen and input · rename · end · reopen · opening the folder that holds it — the live screen gets only the name, status and CPU, it's left out of history search and Today's work, its Rules window (list · preview · open) doesn't open and its Auto mem tag on the chart never shows the changed color, and notifications say only "Locked session". Other browsers must unlock separately
- **What it can't protect**: someone sitting at this Mac can still read it in the terminal, tmux or the log files (`~/.claude`) — lock your Mac when you step away (⌃⌘Q) and turn on disk encryption (FileVault). Also, anyone who can operate the dashboard (at your Mac) can ask another session's Claude to read the locked logs or reset the lock — the lock is a screen against screen sharing and people looking over your shoulder
- **Terminals and the lock**: a terminal opened from the dashboard and any `claude` or `codex` started inside it are locked together. But the lock **does not cover everything** — (1) any command can run in an open terminal, so it can read another locked session's log files directly. (2) A short `claude -p` or `codex exec` run in a locked terminal, and a session that started and ended while the dashboard was off, **may not be locked** (they may show in history, search and Today's work)
- **Password · reset**: the password is stored only as scrypt (no original) in `~/.agent-dashboard/lock.json` (readable only by you). 5 wrong tries block for 5 minutes, then twice as long each time (up to 1 hour). Forgot it? In this Mac's terminal: `agent-dashboard lock reset` (deletes the password and the locked list — not possible from a browser). If the lock file is damaged and cannot be read, sessions stay locked rather than unlocking; the same command resets it
- A lock follows the session name plus the session id — renaming keeps the same session locked, and after a restart (new id) the same name is locked again. Renaming from the dashboard moves the lock to the new name (still locked after a restart)

## Security

- **`127.0.0.1` only** — requests whose Host isn't localhost are rejected (blocks DNS rebinding). Prompts and code paths are visible, so don't share the address.
- **`~/.agent-dashboard/token`** — a secret token just for this dashboard. It's generated per machine on first run (readable only by you, 600) and is **never put in the page** (anyone can fetch the page files — including other accounts on the same Mac).
  - **Login**: only a browser that arrives through a **login link** (valid 10 minutes, once — a second visit says it was already used) made from this token gets a cookie. The link is printed in the terminal on start; later the `open` command ("Log in again" in the table above) opens one for you. The link immediately redirects to `/`, so it doesn't stay in the address bar or history.
  - The cookie can't be read by page scripts (HttpOnly), isn't sent with requests from other sites (SameSite=Strict) and expires after 7 days. Its value is a signature made with the token, not the token itself.
  - Reading history and sending commands (typing into a terminal, ending, starting an agent …) require login. The page's requests carry a header other sites can't add, and requests from pages on other ports of this Mac are rejected too.
  - Before handing over the link, `open` checks that the server on that port really is this dashboard (an answer signed with the token). If another program grabbed the port, the link is not sent. The server listens on both `127.0.0.1` and `[::1]` so another program can't take over the IPv6 side of `localhost`. If another program is already using the same port on `[::1]`, the server explains why and doesn't start (otherwise open tabs could send it the cookie).
  - Don't share it. If it leaks, delete the file and restart: you get a new token and every login is ended.
  - Older versions kept it in `.dashboard-token` inside the repo folder. On first start the value is moved to the new place once and the old file is deleted (open tabs keep working). A token file that is a symlink is never used.
- **The terminal window** opens only in a logged-in browser, and every input is checked for login and origin. If the login ends or the session gets locked while it is open, it is cut off within a second. Only tmux sessions in the list can be opened.
- **A new terminal** can run any command with your permissions on this Mac. It always opens in your home folder, and the server decides which shell to start (a folder, command or shell path sent by the browser is ignored). The login and origin checks are the same as for every other action.
- Files pasted into the terminal window are saved only under `~/.agent-dashboard/uploads/` with a new name (the browser can't choose the path) and **deleted automatically after 14 days**.
- Open folder (VS Code · Cursor · Finder) only opens **folders of sessions currently in the list**; any other path sent by the page is rejected.
- New session · open folder · restore only use **folders under your home folder**. Symlinks are resolved first, so a link inside your home pointing outside it (e.g. to `/etc`) is rejected.
- Aborted or oversized requests are rejected right away (body limit 413, files 25MB). If an upload is cut off midway, no half-written file (`.part`) is left behind.
- The `~/.agent-dashboard` folder is yours only (700), and the files in it (log, settings backups, restore list) are readable only by you (600). On start the server also tightens older folders, subfolders and files that were created wider (only narrowing; symlinks are not followed).
- Reading the session list and history also requires the same login as commands (so other accounts or programs on the same Mac can't read your conversations).
- Every response carries `X-Frame-Options: DENY`, `frame-ancestors 'none'` and `nosniff`, so another website can't load this page in a hidden iframe and trick you into clicking a button.
- A Content Security Policy limits the damage if a bug (XSS) ever slips into the page: scripts only from this server (`script-src 'self'`, no inline scripts or onclick), connections only to this server (`connect-src 'self'`), no plugins or `<base>`, and `Referrer-Policy: no-referrer`.
- **The only outside connection**: once a day at startup it asks npm for this package's latest version number (fixed `registry.npmjs.org` address, 3-second limit). Nothing about you is sent (the only header is `agent-dashboard/<version>`). It never downloads or installs anything — if a newer version exists it just says so in one startup log line and in the "Version" row of the environment check. The result is remembered in `~/.agent-dashboard/update-check.json` (600), so it doesn't ask again within a day. To turn it off, start with `DASHBOARD_NO_UPDATE_CHECK=1` (or `NO_UPDATE_NOTIFIER=1`) — for autostart, set it and run `autostart on` again.
- Permission modes follow your own Claude settings. The dashboard never uses permission-skipping flags.
- A new session's first prompt is never passed as a claude argument (arguments are visible to other accounts on this Mac via `ps`). Once the session's input box appears (usually about a second), it is pasted through a tmux buffer, so text starting with `-` (e.g. `--permission-mode …`) can't be read as an option either. If the folder-trust prompt is showing, the card says so and it waits (up to 10 minutes) for your answer. If it still can't be delivered, your text is put back into the first-prompt box of New task and a notice tells you.

## How it works

It doesn't touch hooks or global settings — it **only reads**. One exception: a status line, if you turn on usage limits.

| Reads | To learn |
|---|---|
| `~/.claude/sessions/*.json` (falls back to `claude agents --json`) | live sessions and their exact state |
| `~/.claude/projects/**.jsonl` · `~/.codex/sessions/**.jsonl` | prompts · answers · tools · model · context · subagents · messages between sessions |
| `ps` · `lsof` · `tmux` | running processes, working folders, terminal screens, prompts on screen (detected by the `Enter to …` / `Esc to cancel` line at the bottom) |

- Updates use **SSE** — the server builds the state every 2 seconds and sends it **only when something changed**. Terminal screens arrive over the same connection (the raw output of tmux control mode, `tmux -C`).
- Transcript files over 100MB are read **incrementally** (only the new part). How long building the state takes is shown at `/api/perf` (with server memory) — on the author's Mac in daily use, median 37ms and max 88ms over the last 30 ticks (2026-11-13).
- The read window loads **80 items at a time** from the server (search is filtered server-side too). The history cache keeps only the 30 most recently opened sessions for 30 minutes, so it doesn't grow while the dashboard stays up.
- The screen redraws only what changed, and the read window renders 80 items at a time.

```
agent-dashboard/
├─ server.mjs          # start the server · security checks at the request entry (Host · origin · login) · route table (ROUTES) · static files · wiring the areas together
├─ adapters/           # per-tool differences only — claude.mjs (+ claude/ pieces) · codex.mjs (+ codex/ pieces: today's work · record format) · index.mjs
├─ lib/                # one job per file
│  ├─ live-feed · state · procs · tmux · dialog   2-second tick · SSE · build state · process list · tmux control · prompt detection
│  ├─ term-api · term-control                     terminal window — open · close · input · size · tmux control-mode connection
│  ├─ dialog-watch · peer-links                   watching for prompts (every other tick · mismatch log) · linking messages between sessions
│  ├─ commands · spawn · models · open-dir · env · launch  commands (end · rename · new session …) · new-session args · model alias list · open folder · environment check · hints matching how you started it
│  ├─ body · uploads · respond · validate         request bodies · uploaded files · response shapes · input checks
│  ├─ token · auth · login-open · paths · accounts · perms    secret token · login link · cookie · open (server check) · paths (inside-folder checks) · other accounts · tmux servers (configured only) · file permissions
│  ├─ usage-bridge · claude-settings · bridge · status · limits · usage   usage limits (status-line bridge · clearing old limit history · token totals)
│  ├─ i18n · i18n-en · lang-pref · atomic-write   server text in two languages (dictionary) · terminal · notification language · safe file writes
│  ├─ node-check                                  Node version check at start
│  ├─ recent · restore · restore-cli · runner · autostart     restore · restore after reboot · runner · start on login
│  ├─ history-core · history-api · git-commits    shared transcript reading (new lines only · grouping into turns — adapters only interpret lines) · read window · search · today's work · commit titles
│  ├─ rules · rules-api · secret-mask             Rules it reads (recorded list → rows · documented-rule estimate without a record) · routes, open-in-editor and preview (list number only · inside home · locked sessions 423 · first 40 lines, secrets hidden by secret-mask)
│  ├─ notify · notify-api · housekeeping           notifications (what and when · settings · routes) · cleanup at start and every 6 hours
│  ├─ paging · filecache · lru · serial · lock · util   paged history · caches · ordering
│  └─ demo · demo-en                              demo data (both languages)
├─ bin/                # agent-dashboard.mjs (start · run · restore · open · autostart) · statusline.mjs (status-line bridge source)
├─ public/             # UI (vanilla HTML/CSS/JS, no build)
│  ├─ index.html       # structure (no token — login is a cookie)
│  ├─ css/00-base.css ~ 12-narrow.css   # styles, one file per area, loaded in number order (narrow-screen @media in the last file)
│  └─ js/00-dict-*.js ~ 34-season.js     # behavior — UI language (dictionary · t()) · saved settings (00-prefs) · one file per area (list · org chart · history · terminal window · notify · restore · search · today · shortcuts …), loaded in number order
└─ test/               # node --test · _helpers (temp folders · starting servers · requests) · fake-bin (fake tmux · claude · ps · lsof · open · osascript)
```

What each file does, the path of one request and where the security checks sit are in the [code map (docs/ARCHITECTURE.md, Korean)](docs/ARCHITECTURE.md).

### Adding another agent

Add a file with the same shape to `adapters/` and one line to `adapters/index.mjs`. See the comments in `adapters/index.mjs` for the shape.

### Demo mode (screenshots, talks)

```bash
DEMO=1 PORT=4646 npm start
```

Shows the UI with fake data (Project1, Lead Manager, …). No commands are executed. The images in this README were taken in demo mode.


### Tests

```bash
npm test
```

Uses Node's built-in test runner (`node --test`), nothing to install. The tests cover transcript parsing · prompt detection · the terminal window · security (token, Host, Origin, paths, file permissions) · commands · restore · runner and more.
- Test servers briefly use ports 4683 and 4690–4699. Instead of real sessions and tmux they use a temporary home folder and the fake commands in `test/fake-bin` (tmux · claude · ps · lsof · open · osascript), so your `~/.claude` and `~/.agent-dashboard` are never touched.
- GitHub Actions runs `npm test` on every push to main and every PR, on Ubuntu · macOS × Node 18 · 20 · 22 · 24 (badge above). Real macOS notifications (osascript) are tested only on macOS; the "approval needed → notification" wiring is also tested on Linux with a fake osascript.

## Supported environment and limits

| Item | Supported | Limits |
|---|---|---|
| OS | **macOS** (where it's built and used daily) | **Linux is experimental** — sessions come from `ps`, working folders from `/proc` (or `lsof`), folders open with `xdg-open`, and there are no macOS notifications. Only the tests run there (CI). **Windows is not supported** — it explains why and exits (Linux inside WSL counts as Linux) |
| Node.js | 18 or later (22 · 24 recommended) | Below 18 it won't start. 18 · 20 and odd versions are end-of-life, so it prints one line and starts |
| tmux | Built assuming 3.0 or later (used daily on 3.6) | The default socket is always read. For servers started with `tmux -L name` · `-S path`, list them in `DASHBOARD_TMUX_SOCKETS=socket:socket` and their sessions show up, with the terminal window and End going to that server (the socket for `-L name` is `/tmp/tmux-$(id -u)/name`). Only sockets you own that aren't symlinks are accepted; nothing is discovered automatically. New sessions go to the default server |
| Claude Code | Latest recommended (used daily on 2.1.323 · format changes show a warning in the environment check) | Status comes from the `~/.claude/sessions` files; older versions without that folder use `claude agents --json`, and without that it guesses from processes (weaker "needs approval" detection). Prompts are detected from the **English screen text**. If record or session file shapes look different, the "Record format" · "Session file format" lines in the environment check turn into warnings (with the checked and current versions) |
| Record folders | Folders moved with `CLAUDE_CONFIG_DIR` · `CODEX_HOME` | By default the one value of the shell that started the dashboard. Add other account folders with `DASHBOARD_CLAUDE_DIRS=~/.claude-work:…` (only folders under home, owned by you, not linking outside — others are skipped with the reason in the environment check). Sessions · history · search · reopen work per account; usage limits · default model · new sessions use the default account; Today's work is combined. Codex reads one folder |

- **The terminal window and End work only for sessions started in tmux.** Sessions started outside tmux, in a terminal app or an editor extension (VS Code · Cursor), are view-only.
- **It opens the browser by itself only when started from a terminal.** With autostart, the runner (`run`) or `--no-open` it doesn't, so open the login link printed in the terminal or run the `open` command ("Log in again" in [commands at a glance](#run--commands-at-a-glance)). If you started it with `run` (the runner), the link is in `~/.agent-dashboard/server.log`.
- If a project's `.claude/settings.json` has its own `statusLine`, sessions in that project don't get account usage limits (the status-line bridge isn't called).
- **Codex is partial** — list · status · context · read window · terminal window (tmux) · search · **Today's work** (prompts · commands · commits · tokens — edited files are not in its transcripts, so they show "not supported") · the "Codex record format" environment check work (verified with 0.125 transcripts). Prompt detection · account usage limits · subagents · messages between sessions · new session · restore · Rules it reads are Claude Code only.
- No Gemini or other tools yet (each can be added as one adapter file).
- **This Mac only.** The server listens on `127.0.0.1` only; there is no access from other devices or remote access (login · tunnels · cloud).
- If several sessions start in the same folder without `--resume`, they're matched by process start time. After `/clear` in a long-running session they can occasionally get mixed up.
- If Claude Code changes its transcript format, some details may be wrong (only the adapter needs fixing).
- Prompts are detected from Claude Code's English hint line at the bottom of the screen **or** from numbered options with a cursor (❯). If one of them changes the other still catches it, and when the signals (including the official status) disagree, the **"Approval detection"** row in the environment check turns into a warning. While the terminal is in transcript view (Ctrl+O) the prompt is not on screen, but "Needs approval" still shows from the official status (not counted as a mismatch) — press Ctrl+O again in the terminal window to see the options.

## If something goes wrong

Please use the [bug report form](https://github.com/Yun7420/agent-dashboard/issues/new?template=bug_report.yml). Open ⋯ at the top right → Help → **"Copy check results"** and paste it in (it only has versions and check results — no paths or session names). For security issues, please report [privately](https://github.com/Yun7420/agent-dashboard/security/advisories/new) instead of opening a public issue.

## License

[MIT](LICENSE)

This is an unofficial personal project and is not affiliated with or endorsed by Anthropic, OpenAI or Google. Claude, Claude Code, Codex and Gemini are trademarks of their respective owners.
