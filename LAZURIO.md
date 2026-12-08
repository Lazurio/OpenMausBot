# Lazurio OpenMausBot: fork contract

`Lazurio/OpenMausBot` is Lazurio's distribution of
[OpenMausBot](https://github.com/milind-soni/OpenMausBot) (Apache-2.0), the
runtime for the bot teams of Lazurio Environments (Lazurio decision 0169;
plans DEV-6632 and DEV-6673 in the Human and Machine Mission Control). It
follows the `Lazurio/t3code` model:

- **Upstream's core, shaped by Lazurio's model.** Bots, roles, teams,
  planning, routines and chat stay upstream's, with upstream's look and
  branding, built without `enterprise/` (below). Where upstream assumes
  something Lazurio's model contradicts (a computer, browser, sign-in or
  access level per bot), the overlay changes it and removes upstream's way
  from the code ([principles](#how-lazurio-shapes-mausbot)). Anything that
  could live upstream is written to be proposed upstream.
- **Exact upstream base.** `main` is an exact upstream stable tag
  (`vX.Y.Z`) plus a short, meaningful Lazurio overlay of linear commits. It
  never follows upstream `main`, and never contains a merge commit.
- **Rolling patch-stack.** A new upstream tag is taken by rebuilding the
  overlay on it by intent in a candidate branch; only the Organization Admin
  replaces `main`, with an exact `--force-with-lease`, after green candidate
  CI and after the old `main` is captured by an immutable release
  (Organization policy: HumanAndMachine-ai_GEN3 `AGENTS.md` and
  `ARCHITECTURE.md` §7).
- **Own releases.** `vX.Y.Z-lazurio.N`, published only by
  `lazurio-release.yml` after approval in the `lazurio-openmausbot-release`
  environment. Lazurio Machines install the linux-x64 archive of a release.
- **Upstream automation stays off.** Upstream workflow files are kept
  unchanged but disabled in this repository's Actions settings; only the
  `lazurio-*` workflows run.
- **Rebase merges only** into `main`; every change to an upstream file is
  listed in `allowed_upstream_changes` of `lazurio-fork-ci.yml`.

## How Lazurio shapes MausBot

Read this before you change behaviour here. MausBot is one of the three apps
of a Lazurio Environment: Chat (Lazurio's T3 Code), Apps (the Launchpad) and
Automate (MausBot). The Environment, not MausBot, owns the computer, its
programs, the browser, the sign-ins and the integrations. Where upstream
assumes otherwise, the overlay follows these principles. They come from the
root decisions of `HumanAndMachines/Lazurio` (`manual/decision-register.md`:
0162, 0169, 0172 with its addendum of 2026-10-19, 0181, 0191 with points 34
and 41–43, 0195, 0209) and `manual/environment-browser.md`; plan DEV-6673
builds them.

1. **One Environment is one computer.** Bots, T3 Code threads, other agents
   and Buddy work in the same Environment: the same files, programs, browser
   and sign-ins. A bot is to MausBot what a thread is to T3 Code, a way to
   run an agent there, never a computer of its own: no VMs, cloud computers,
   lent, shared or team computers, and no sandbox per bot.
2. **Full access by default, for every bot.** Every bot runs at Full, as
   T3 Code runs `full-access`, without anyone turning it on: no default Ask,
   no approval before contacting another bot, no warning gate before Full.
   A person may choose to supervise a piece of work, as T3 Code allows;
   nothing chooses it for them. Narrower rights mean a separate Environment.
   Full access is not consent to publish: merges, releases and writes to
   connected apps keep their own gates.
3. **Access is shared, never split per bot.** Wherever the Environment is
   signed in, every bot reaches: the Environment browser, the tools and
   Integrations of the Launchpad Settings (an app's own tool, Executor,
   Composio) and the CLI logins (`gh`, `codex`, `claude`). MausBot has no app
   switches, MCP registries, keys, saved logins or accounts per bot, and holds
   no credentials of its own. Engines use the Environment's CLI logins; a
   signed-out engine links to the Launchpad Settings
   ([Engine sign-in](#engine-sign-in)). AI accounts come from there too:
   in Henry's Environment its own account paid for by the Organization
   (0169, amended 2026-12-06), which the Organization's AI pool carries
   where the Organization has that add-on (0181 and 0209).
4. **One browser; a bot works in its own tabs.** The Environment has one
   browser (one Chromium with one profile, DevTools on `127.0.0.1:9222`).
   A bot opens its own tabs in it through Lazurio's `agent-browser`, as a T3
   Code thread does, with the session `bot-<id>`. The bot's strip holds its
   tabs in its holder file (`bot-<id>.json`), which MausBot's server writes;
   deleting or archiving the bot removes its tabs there and ends the bot's
   `agent-browser` session, so its daemon holds nothing, and the Platform's
   hub ends a tab nothing holds. A person sees a bot's tab
   and works in it at the same time as the bot, in MausBot's right panel,
   through the Platform's view (`browser.<…>/t/<id>`) and New tab: the same
   view as in T3 Code and the Launchpad, from the Platform's vendored browser
   contract. MausBot builds no browser, viewer, profile manager, egress proxy
   or `agent-browser` configuration of its own.
5. **Programs run on the Environment's screen.** Programs installed in the
   Environment (Blender, for example) run on its one screen. Bots control
   them through the Environment's Computer Use, the `computer` tools every
   agent on the Environment gets, taking turns with the other agents, since
   there is one mouse and keyboard; the browser keeps running beside it.
   Computer Use is a service of the Environment, not of MausBot (Operator
   decision of 2026-10-21): LazurioPlatform runs it on the screen and
   registers it for every agent like Executor, and MausBot keeps no computer
   machinery of its own. People watch the screen on the Environment desktop,
   the second wave of the Environment browser plan (DEV-6646).
6. **Everything starts in the Lazurio Folder.** Bots start in the Folder,
   read its `AGENTS.md` and guides, and create worktrees as those guides say.
7. **Results and questions reach people through Chat.** A bot hands a result worth
   reporting to a T3 Code thread, which tells the person (Lazurio/LazurioPlatform#182).
   When it needs a person's decision, it calls `ask_person`: a normal T3 chat on
   this Environment asks with its question tool and returns the verbatim answer.
   Give a stable question id, context, 2–4 options, what continues or waits
   meanwhile, and the related issue/PR link. Do independent work while waiting;
   a default or silence never grants publication consent. Native engine questions
   use the same relay. Missing T3 reports `ask-person-unavailable`; the question
   stays open in MausBot. See [the contract](docs/lazurio-person-questions.md).
   T3 Code agents, and later Buddy, create and manage bots through MausBot's
   CLI and MCP.
8. **Remove, don't hide.** What contradicts these principles leaves the
   code, the API, the CLI, the agents' tools, the UI and the documentation,
   so no agent finds it; the manifests in `lazurio/removals/` keep it gone
   ([below](#what-the-overlay-removes)). No compatibility or migration code:
   MausBot does not run on customer Environments yet.
9. **Like Lazurio's T3 Code wherever both do the same thing.** The right
   panel, the model picker, engine sign-in, access level and the words people
   read follow Lazurio's T3 Code rather than upstream MausBot (0191 point 34).
   To people a Lazurio Environment is "Prostředí", a browser tab is "karta",
   and Czech addresses them formally (vykání).
10. **A fork that rebuilds.** The overlay stays a short linear patch stack on
    an exact upstream tag, Lazurio-only code lives in Lazurio-named modules,
    and each change says which principle it serves.

**Today against the principles (2026-10-21).**
- **Done:** removed MausBot's own computers and its own control of the
  screen of the machine it runs on, integrations, sign-ins, Cloud and
  telemetry (1, 3 and 8); per-bot tool selection, so every bot gets the
  Environment's tools (3); engine sign-in through the Launchpad (3); every
  bot at Full on every server, with T3 Code's four levels and no gate before
  Full, before Auto or before contacting another bot (2,
  [Access levels](#access-levels)); bots work in their own tabs of the
  Environment browser, with their own session `bot-<id>` and strip, which
  people see and work in in the right panel Prohlížeč, and MausBot's own
  browser and Computer panel are removed (4,
  [The Environment browser](#the-environment-browser)); the Folder as every
  bot's start (6).
- **Not yet:** no general result report to Chat (7); person questions have their own relay. Bots get the Environment's Computer Use
  (5) as soon as the Platform registers it; MausBot needs nothing more.

Until a gap is closed the sections below describe the code as it is; plan
DEV-6673 tracks each gap.

## In a Lazurio Environment

In the app switch of an Environment (Chat · Apps · Automate) this product is
**Automate**, and we call it **MausBot**; it keeps upstream's look and
branding. Machines install it as the user unit `mausbot.service` at
`https://mausbot.<vm>.<org>.lazurio.io/`; only the names this repository and
upstream own keep `openmausbot` (the release assets, the npm package and its
`openmausbot` CLI, the `OMB_*` variables and the data directory
`~/.openmausbot`).

Bots use the Environment's sign-ins like every other agent there (Lazurio
decisions 0162 and 0172), Composio included: they work in the Lazurio
Folder, read its agent instructions and call the `composio` CLI the operator
signed in from the Launchpad Settings, and get the MCP servers the Platform
registers for every agent, Executor and Computer Use (`computer`) among them.
Codex bots read them from `~/.codex/config.toml` themselves. A Claude bot's
turn runs isolated from the person's Claude Code setup, so the server forwards
the user scope of `~/.claude.json` (where `claude mcp add --scope user`
writes) with the Folder's `.mcp.json`; Claude Code 2.1.306 would read that
scope only together with the person's settings and hooks. A project server
wins over a user one of the same name, and neither shadows MausBot's own.
Other engines (pi, the ACP agents, the API models) get only MausBot's own
servers and whatever their own CLI configures; the Platform registers for
Codex and Claude, the engines the Launchpad signs in. MausBot's own
connected apps, computers and sign-ins are removed from the code
([below](#what-the-overlay-removes)). Narrower access than the Environment's
means a separate Environment.

### Engine sign-in

**Decided on 2026-10-19 (the Organization Admin): as in Lazurio's T3 Code.**
Engines use the Environment's own CLI login, which the person connects in
the Environment settings of the Environment's Launchpad (Getting started,
`/settings/start`). MausBot keeps no sign-in of its own: it only reads each
engine's login status. The Launchpad signs in Codex (`~/.codex`) and Claude
(`~/.claude`), the engines of LazurioPlatform's `src/launchpad/ai-sign-in.ts`.
When one of them is signed out, its card says that the account is connected
in the Environment settings and offers two things: **Otevřít Nastavení
Prostředí**, a link to Getting started of this Environment's Launchpad opened
in a new tab (as T3 Code's "Open Getting started"), and **Zkontrolovat
znovu**, which reads the machine login again. It shows no terminal command
and starts no device, OAuth or pasted-code flow. The chat's line for a turn
Codex or Claude refused signed out says the same. Every other engine the
Launchpad cannot sign in (Cursor and the other subscription CLIs) keeps
upstream's card with its own CLI command, run on the Environment's machine;
ACP's native `authenticate` for them is that same CLI login, not a
credential MausBot holds.

**Codex on the Environment's own AI (decided on 2026-10-21, the Organization
Admin).** Where the Organization has the AI pool or gateway add-on (0181,
amended 2026-12-06), Lazurio Machines configure Codex for it in its system layer, `/etc/codex/config.toml`: a model provider that
needs no OpenAI sign-in and, for a gateway, its one model. Codex then needs no
ChatGPT login, and Lazurio's T3 Code reads it so. MausBot asks Codex the same
way, on the app-server it already asks for the account at every engine check:
the effective configuration (`config/read`, whose `origins` name the layer of
each value) and the account (`account/read`, `requiresOpenaiAuth`). When the
system layer sets a provider other than `openai` that needs no OpenAI sign-in,
Codex counts as signed in and shows no sign-in card; a bare model id goes
without `modelProvider`, so Codex uses its configured provider for turns,
resumed threads and background calls; and the configuration's `model` is
Codex's default, so new bots default to Codex with it. A provider set anywhere
else (the person's own `~/.codex/config.toml`, a project's `.codex`, a flag),
`openai` and an answer MausBot cannot read keep upstream's routing: a bare id
is an official model and goes to `openai`, so a local provider such as oMLX
never takes an official model. Visitors of a public Environment keep every
MausBot feature, routines included; the provider's spending cap is the
backstop. The Lazurio side is `server/drivers/lazurio-codex-environment.ts`
with hooks in the Codex driver, its catalog and its account read;
`server/drivers/lazurio-codex-environment.test.ts` and
`server/lazurio-codex-environment.e2e.test.ts` cover that layer, an `openai`
provider with and without a login, an unreadable configuration and a local
provider in `~/.codex/config.toml`.

The person's language comes from the shell's document, `lazurio.shell.v1` at
`/.lazurio/shell.json` on this origin (`locale`; Czech unless the profile is
English). The link is shown only when everything binds to this Environment:
the page is `mausbot.<base>.lazurio.io`, the document's `current` is `<base>`,
that Environment's `apps.apps` is exactly `launchpad.<base>.lazurio.io` with
the page's scheme, and the document came from this origin without a
redirect. Otherwise the card names the Environment settings without a link.
This is the one thing MausBot reads of the shell's data. Outside Lazurio the
shell's script does not run, so `<html>` carries no `data-lazurio-theme`,
nothing is read and upstream's card, with the engine's own sign-in command,
stays. The Lazurio side is one module,
`src/components/LazurioEngineSignIn.tsx`, with one hook in
`src/components/EngineSetup.tsx` and one in `src/components/ChatView.tsx`;
`src/components/LazurioEngineSignIn.test.ts` covers Codex and Claude under
the shell, the English profile, a foreign Launchpad origin, a mismatched
`current`, a redirected or foreign-origin document, an unreadable document,
Cursor keeping upstream's card, and the card outside Lazurio.

### Access levels

**Decided on 2026-10-19 (the Organization Admin; root decision 0172 with its
addendum of 2026-10-19).** Every bot runs at **Full access** by default, as
Lazurio's T3 Code runs `full-access`, on every server, a hosted company
workspace included, and nothing turns it on, lowers it or asks first. A
person may choose to supervise a bot or a conversation with the levels of
T3 Code: Ask for approval (`approval-required`), Auto-accept edits
(`auto-accept-edits`) and Approve for me (`auto`), on a bot, a thread, at
creation or as the new-bot default; nothing chooses one for them. A level
the bot's engine does not run (Auto-accept edits on Codex) is refused when
the bot is created, as on a thread. Bots contact, delegate to and post in rooms without a person's
approval. Real questions a bot needs answered, and missing sign-ins, still
reach a person, and under a supervised level OpenMausBot's own proposals
(profile, routine, team setup, skill) keep their review cards. Full access is
not consent to publish: merges, releases and writes to connected apps keep
their own gates (the Steward team's rules, GitHub rights and branch rules).
Narrower rights mean a separate Environment. What upstream had beyond this
is removed ([below](#what-the-overlay-removes)), and
`server/lazurio-full-access.e2e.test.ts` checks it on a real server.

## The Environment browser

**Decided on 2026-10-19 (the Organization Admin; root decision 0191 points
34 and 41–43).** A Lazurio Environment has one browser: one Chromium with one
persistent profile, DevTools on `127.0.0.1:9222`, whose sign-ins belong to
the Environment and are shared by every T3 Code thread, agent and bot. A bot
is to MausBot what a thread is to T3 Code: it has no browser, profile or
computer of its own, and it opens its own tabs in the Environment browser.

- **Its own session.** A bot's agent-browser session is `bot-<id>` (the
  prefix the Platform reserves for MausBot; an id outside `[A-Za-z0-9_-]` or
  too long is rewritten with a digest, as T3 Code names a thread's). The
  Browser part of a bot's instructions names it and the Platform's commands:
  `lazurio browser window --session bot-<id>` opens the bot's window and
  prints the link a person opens to work in the same tab, `agent-browser
  --cdp 9222 --session bot-<id> <command>` works in it from the bot's shell
  (the CLI, not an MCP server or a tool of MausBot's own), and `lazurio
  browser done --session bot-<id>` lets it go. As T3 Code does for a thread,
  the commands a bot's Claude or Codex agent runs also carry
  `AGENT_BROWSER_SESSION=bot-<id>` while the Environment declares its browser
  (Codex through its shell policy too), so a command without `--session`
  still uses the bot's session; other engines rely on the explicit
  `--session`. `request_sign_in`'s "browser" place is the Environment browser.
- **The bot's strip.** The server keeps
  `$XDG_RUNTIME_DIR/lazurio-browser/holders/bot-<id>.json`, the holder file
  the Platform's hub reads: a tab enters it when the bot's session binds it,
  which `lazurio browser window` does. The file is written atomically and
  owner-only and reconciled with the hub's list of live tabs, by the
  Platform's own code (below).
- **Archive and delete.** Archiving or deleting a bot removes its holder
  file and ends its agent-browser session (`lazurio browser done`), so its
  daemon holds nothing. The hub ends a tab that nothing else holds and nobody
  watches; a tab another strip or the Launchpad also holds is only released.
  At start, the strips and sessions of bots that are no longer live go too.
- **Nothing browser-like of MausBot's own.** MausBot starts no browser,
  daemon, viewer, profile manager or egress proxy and sets no
  `AGENT_BROWSER_CONFIG`, `AGENT_BROWSER_SOCKET_DIR` or
  `AGENT_BROWSER_NAMESPACE`, so the Platform's idle limit applies to the
  bots' daemons.
- **Without an Environment browser** (outside Lazurio, or where `lazurio
  browser link --json` declares none) bots have no browser. Their
  instructions say so plainly and forbid starting one; upstream's engine is
  not kept as a fallback.
- **People** see a bot's tabs and work in them with the bot in MausBot's
  right panel, Prohlížeč ([below](#the-browser-panel)), through the
  Platform's view `browser.<…>/t/<id>`.

### The browser panel

**Decided on 2026-10-19 (the Organization Admin; root decision 0191 points
13, 34, 36–38 and 41, 0195 points 13–15).** MausBot's right panel is
**Prohlížeč** (English "Browser") and works like a T3 Code thread's right
panel (principle 9, `manual/environment-browser.md` of the Lazurio root):
upstream's Computer panel and its own live view of the screen are removed
([below](#what-the-overlay-removes)).

- **The bot's strip.** The panel shows the server's answer to `GET
  /api/bots/<bot>/browser`: the bot's tabs, each with its Platform view
  `<view origin>/t/<id>` (the origin `lazurio browser link --json`
  declares), whether the bot's own agent-browser works in it and which other
  strips hold it too (a dot marks both). Another holder is named only to whoever
  may see it, by the rules that gate `/api/bots/<bot>`: the Launchpad to
  everyone, a bot to whoever may see that bot, a T3 Code thread or any other
  strip only to whoever sees everything (the owner, an admin); anyone else gets
  `alsoHeldElsewhere`, with no name or id. Each tab is a frame of the view with
  the contract's frame attributes; the bot and the person click and type in
  the same tab at once, and nothing is handed over or locked (point 13). The
  strip is read every 5 s while the browser is in view.
- **"+" is Nová karta**, the shell's `<lazurio-new-tab>` (contract C10), as
  in T3 Code and the Launchpad: a page it opens or a tab chosen in Přehled
  becomes a tab of the strip, which the bot holds (`POST
  /api/bots/<bot>/browser/hold`, the contract's one write of the holder
  file); its tool **Soubory** opens the Files view. With an empty strip the
  panel shows Nová karta. Where the shell defines no Nová karta there is no
  "+".
- **× lets a tab go** (`POST …/browser/release`), with **Vrátit** for 7 s
  (`browserTimes.undoMs`, inside the hub's 8 s): the notice says what becomes
  of the tab, as T3 Code's strip does (the bot works in it, another place
  holds it, or it closes in the Environment). The tab is out of the strip only
  while the release is on its way: the server's answer decides after, so a tab
  the bot binds again shows again, a failed release brings the tab back, and a
  link, a sign-in or the bot's new window that asks for it meanwhile holds it
  again. A link to a tab and a tab a page opens are held the same way, and a
  tab whose view says it ended leaves the strip.
- **The panel opens by itself** where it sits beside the chat (not on a
  phone's width), on the tab, when the bot's session opens a new window or
  tab (0195 point 15: the server announces it on MausBot's existing event
  stream, `lazurio-browser-tab`, only for bindings after start), and when
  the bot asks the person to sign in, enter a two-factor code or solve a
  CAPTCHA (`request_sign_in` in the Environment browser: the card names the
  bot's tab, `signIn.tab`), once per card; the card also offers to show the
  tab. In a room it opens on the tab of the member that opened it or asked.
- **Where else it opens.** The button sits in the bot's header in Simple and
  Advanced alike. A plain click on a link to a tab of this Environment's view
  opens the panel on that tab instead of a new tab of the person's browser
  (in a room, a tab a member already holds).
- **Lazurio accounts go to the person's own browser** (points 36–38). A
  sign-in at `lazurio.io` (Lazurio sign-in, the Dashboard, the vault, another
  Environment, this Environment's Apps, Chat, Automate and browser view) is
  never opened in the panel: its card asks the person to sign in in their own
  browser and links there, and the bot's instructions say the same. Links to
  another Environment's view or any other page stay links of the person's
  browser.
- **The other views** are upstream's: **Files** (Soubory), the bot's folder
  and worktree with the files the chat changed, in every mode; **Routines**
  and **Data** only in Advanced (a data result the person opens still shows
  Data).
- **Without an Environment browser** (outside Lazurio, local development)
  the strip answers `{"available": false}` and the panel says the browser is
  not available; Files stays.
- **Words** come from the shell's language (Czech unless the profile is
  English: Prohlížeč, Soubory, Rutiny, karta, Nová karta, Vrátit, Prostředí),
  English outside Lazurio; a tooltip is the control's name. The content of
  upstream's views keeps upstream's i18n.

The Lazurio side is `src/components/LazurioBrowserPanel.tsx` (the panel),
`src/components/LazurioBrowser.tsx` (the header button, the one hook of
ChatView and GroupView and the sign-in card's line),
`src/lib/lazurio-browser-panel.ts` (its state and words),
`shared/lazurio-browser.ts` (the wire types, the event and the Lazurio account
rule) and `server/routes/lazurio-browser.ts`, with one event case in
`src/state/store.tsx`; `src/lib/lazurio-browser-panel.test.ts`,
`server/lazurio-environment-browser.test.ts` and the e2e test cover the strip,
Nová karta's choices, hold and release, the announcement of a new tab, the
sign-in tab, rooms and the absence of the Computer panel.

The file rules come from the Platform's contract module, vendored by digest
from a release into `lazurio/browser-contract/` with its MIT licence, the
Platform's `NOTICE` and `provenance.json`
([runbook](docs/operations/lazurio-fork-release.md#the-environment-browser-contract)).
`server/lazurio-environment-browser.ts` is the strip, the session name and
the instructions; `server/index.ts` starts it after the Store and adds the
Browser part to each turn. `scripts/lazurio-browser-contract.node-test.mjs`
runs the release's vectors against the vendored copy;
`server/lazurio-environment-browser.test.ts` covers two bots with separate
tabs, archive and delete, session names and the declaration against the
real file layout; `server/lazurio-environment-browser.e2e.test.ts` does the
same through the running server with a stand-in Platform CLI
(`OMB_TEST_ENVIRONMENT_BROWSER=1` in `scripts/control-omb.ts`) and checks
that the server starts no browser or agent-browser process.

## What the overlay adds

- **The open-source edition.** Upstream's `enterprise/` folder is removed
  from the tree: it is under the OpenMausBot Enterprise License, which forbids
  redistribution and hosting for third parties (`LICENSING.md`, issue #35).
  The server reports `{"edition":"oss"}`. `lazurio/vitest.config.mjs` skips
  the three upstream tests that read the layer's source; CI, the contract
  test and the archive smoke fail if the folder comes back or is packed.
- **Release distribution**: this file, the runbook, the `lazurio-*`
  workflows, the archive script and the contract and CI-scope tests.
- `OMB_DEFAULT_BOT_CWD`: new bots start in the Lazurio Folder, whichever
  path creates them (New bot and `POST /api/bots`, the first bot on an empty
  server, a Chief's `create_bot` and team setup, imports). A request that
  names a folder, or explicitly none, decides for itself. Upstream's
  `newBotDefaults.profile.cwd` covers only New bot. `server/default-bot-cwd.ts`
  plus small hooks in the Store's two creation points; see
  [`docs/self-hosting.md`](docs/self-hosting.md#where-new-bots-work).
- **GitHub intake**: model-free polling under the Environment's signed-in
  `gh` that hands a bot only real pull request work, a review on a new head
  or an explicitly activated assignment handoff, through the webhook queue
  ([`docs/lazurio-github-intake.md`](docs/lazurio-github-intake.md)). Off
  unless `OMB_GITHUB_INTAKE=1`. Wired through the route module
  `server/routes/github-intake.ts`.
- **WhatsApp intake**: model-free handling of the WhatsApp groups one support
  bot answers in, through the Environment's paired wacli. Only the groups the
  operator maps reach the bot, one group per run through a managed webhook per
  group; a reply goes only to the group that asked, and plain-code guards
  (commercial language, another client's name or login, a foreign repository
  or Environment link, the run's tool log, rate limits) and the operator's STOP
  turn it into a draft for the operator, who also gets escalations and a daily
  digest ([`docs/lazurio-whatsapp-intake.md`](docs/lazurio-whatsapp-intake.md)).
  Off unless `OMB_WHATSAPP_INTAKE=1`. Wired through the route module
  `server/routes/whatsapp-intake.ts`.
- **Steward team**: [`lazurio/teams/steward.openmaus.json`](lazurio/teams/steward.openmaus.json),
  a leader (Henry, Chief of Staff, delegating through `coordinate_bots`) and
  three workers who review pull requests on their exact head and publish only
  on an explicit instruction. Releases ship it at `package/lazurio/teams/`,
  so an Environment imports it from the installed release (Templates →
  Import, or `POST /api/teams/import`) and points `OMB_GITHUB_INTAKE_BOT` at
  the leader. Another persona imports the same file and renames the leader;
  nothing in the instructions names the persona. Steward teams run on
  **Full access, without a sandbox** (Organization Admin decision of
  2026-10-01, issue #3): the Environment, one Machine with one operator, is
  the boundary. Full is upstream's default level (#2808), so imported bots
  start on it and nothing needs setting; Full also survives an engine
  change. Questions and missing credentials still reach a person; GitHub
  rights and branch rules stay the limit.
- **Bots and automations from the command line**: `openmausbot routine`,
  `webhook` and `bot list|show|create|update|model`, and the same routine and
  webhook operations as tools of `openmausbot mcp`
  ([`docs/headless-cli.md`](docs/headless-cli.md#bots)).
  Agents and Buddy make bots, give them their instructions and models, and
  manage MausBot's automations through this CLI, as a person does in the app
  and on its Automations page, in every Environment they reach, without
  attaching the MCP server. The Environment
  is the boundary (Lazurio decision 0172), and the server trusts a caller on
  its own computer as its owner, named by the port of the Machine's MausBot
  (`--port` or `OMB_PORT`). On an Environment the command is the release's
  `cli.js` under `~/.local/share/lazurio/mausbot/current/`, run with the
  Environment's `node`. A webhook's secret is printed only with
  `--show-secret`, or saved to a file only its owner can read. Each command
  calls its MCP tool (`scripts/mcp-automations.ts` for routines and webhooks;
  `create_bot`, `update_bot_profile` and `set_bot_model` for bots, the first
  two also taking a bot's instructions, its SOUL.md), which uses the app's own
  routes, so a bot the CLI makes is the same record as one MCP makes.
  Upstream-friendly; propose it upstream.
- **A web address for one conversation** (issue #67): `/c/<threadId>` on
  MausBot's origin opens that conversation with its bot, once the bots have
  loaded, through the navigation the desktop app's chat links use
  (`openChatLink`); then the address bar shows `/` again. Pairing keeps the
  address: the Environment pairs a browser there in place, and after a code
  typed on the pairing page the app lands on the same address, which it
  writes itself from the thread id, so pairing never leads off the origin.
  The gateway's sign-in keeps the whole address too. An id the app does not
  know opens the app with its notice that the conversation is gone, and an
  address that names no conversation opens the app on `/`; neither is an
  error page. Buddy links a bot to its work with it: Delegace builds the
  link from the `threadId` that `openmausbot run … --json` prints and the
  MausBot origin of the Environment where the bot runs (LazurioPlatform
  `src/buddy/delegace`). `src/lib/thread-refs.ts` (the address),
  `src/hooks/use-external-chat-links.ts` (opening it) and
  `src/lib/phone-pairing.ts` (`pairedDestination`); see
  [`docs/headless-cli.md`](docs/headless-cli.md#run-and-wait).
  `scripts/testing/conversation-address.e2e.test.ts` opens the address in a
  real Chrome on the built app and a fixture server (`OMB_UI_E2E=1`, as
  upstream's browser recipes). Upstream-friendly; propose it upstream.
- **The Lazurio shell slot** in `index.html` and the sidebar, with the room
  the composer keeps for Buddy's launcher ([below](#the-lazurio-shell));
  outside Lazurio nothing renders and nothing moves.
- **No background AI test messages** (Organization Admin decision of
  2026-10-28): upstream sends each signed-in engine a tiny test message in the
  background and moves the default model by the answers. An Environment's
  engines and their costs are the Environment's, so the distribution sends
  none unless the server starts with `OMB_AI_CHECKS=1`; unset, `0` or any
  other value leaves them off, whatever the Machines release sets. The
  person's own Check again still tests an engine. `backgroundAiChecks` in
  `server/tested-ai.ts`; `server/lazurio-ai-checks.e2e.test.ts`.

## What the overlay removes

**Decided on 2026-10-18 (issue #35, DEV-6673 M3).** What contradicts the
Lazurio model is removed from the code, not hidden: agents read the source,
the CLI and the API, and must not find tools Lazurio does not want them to
use. One Environment is one computer; its bots and agents share it and its
signed-in accounts, and integrations come from the Environment.

- **Own integrations**: Composio (key, managed broker and its Worker,
  connector tools, per-bot app switches, the Apps panel and its sidebar
  button), HighLevel, Whop, the tool directory for big apps, the per-bot MCP
  server registry, the first-run import of other apps' settings, skills
  and MCP servers, and the switch that left the machine's own MCP servers out
  of Claude bots (`features.claudeUserMcp`, refused with 400 and dropped from
  a saved config). Since v0.1.130 also treg research and the X card with
  their keys, the phone's apps as bot tools, app-event Automations (app
  triggers, `list_trigger_events`), MCP app connections, a team's shared
  connections, apps a bot inherits from its Chief and the suggestion to add
  a helper-model key. Every Claude bot gets the Environment's user-scope MCP
  servers with the Folder's `.mcp.json`; Codex bots read
  `~/.codex/config.toml` ([above](#in-a-lazurio-environment)).
- **Own sign-ins**: saved logins (`fill_login`), 1Password and the in-app
  Claude, Codex and Grok sign-in flows, the ChatGPT plan engine with its own
  OpenAI sign-in (the Codex engine already reads the Environment's ChatGPT
  login), the Antigravity engine with its own Google sign-in and runtime (the
  Launchpad has no Antigravity sign-in), and added Claude accounts with their
  own configuration folders, the Cursor sign-in for a Grok Bot import (the
  paste import stays), and with them the server's sign-in sessions and
  the `/api/instances/:id/auth/*` routes. Engines use the computer's own
  logins (`codex login`, `claude auth login`, done in the Environment
  settings) and MausBot only reads their status
  ([above](#engine-sign-in)). A saved `config.json` that still has a removed
  engine or account loads and drops it; a bot that used one shows its engine
  unavailable until another is picked.
- **Own computers**: Local VMs (Cua containers) with their image updates, the
  Boat cloud computer, VPS computers and a bot's VPS alias, lent, shared and
  team computers with the team map's computer screens, "Works on" and
  `select_computer`, and lending this computer to My Cloud ("Let your bots use
  this Mac", lent folders, drives and terminal), in the server, the web app
  and the desktop app. Bots work on the host and in the browser.
- **Own computer control** (DEV-6673 task 214): bots controlling the screen of
  the machine MausBot runs on through upstream's Cua driver (Linux, macOS and
  Windows local control, the `computer` MCP tools of the `local` place and
  their approval scope, the Computer part of the instructions), the person's
  control lease (`/api/bots/<id>/computer/control`,
  `/api/internal/computer-control`, the `computer-control` event), the wait and
  park queue for a busy computer (`parked.computer`, `turn.wait_*`), screen
  frames (the live `screen` event, the settled screen capture message,
  `/api/threads/<id>/messages/<id>/image` and the CLI's `--screens` and
  `--max-screens`), `/api/local-computer/interrupt`, the `local` place in
  sign-in cards and prompts, the macOS permission recovery UI, the Cua build,
  prepare and smoke scripts with their `package.json` wiring, and the
  companion's per-device computer access with its desktop viewer relay. A
  screen capture message an earlier release stored is read without its image
  (`server/stale-screen-image.ts`, at the message store's read and in the CLI's
  export), so no page, event, transcript or export sends those pixels, and
  `export --force` still removes the captures an earlier export listed. The
  documentation no longer offers viewing a computer, a Boat or a VPS, or control
  of the host, and the manifest's forbidden strings keep those claims out. Bots
  work in their shell and the Environment browser, and with the programs on the
  Environment's screen through the Environment's Computer Use, the `computer`
  tools LazurioPlatform registers for every agent (principle 5); none of the
  machinery above comes back for it.
- **MausBot Cloud**: purchase and upsell, the Pro plan and its pop-up, Cloud
  credit, the usage meter and plan cards, sleep and wake, a Cloud's first
  hour, what a Cloud's bots say to connect and the keys it holds, the Team
  Cloud dashboard, the Cloud's included decision and extraction relay, moving
  to and syncing with Cloud (Send everything, Keep up to date, Keep here, a
  bot's move into a team, Cloud files sync in the desktop app), and the
  OpenMausBot account sign-in (`openmausbot login`). The cloud-home and Team
  Cloud server modes themselves, upstream's own hosting, stay for now: they
  are woven into owner and guest checks and do nothing on an Environment.
- **Published pages**: publishing a bot's page to upstream's `*.mausbot.page`
  host with a MausBot account (`publish_page`, `unpublish_page`, Share on a
  page's card, the published-page card). A page shows in the chat from the
  bot's folder, as before.
- **Gates before full access**: a hosted workspace's Ask default and its
  refusal of Full without the operator flag `OMB_SHARED_WORKSPACE_FULL_ACCESS`;
  the Custom (`config.toml`) level with the desktop's private two-phase grant
  (Electron's approval coordinator, its IPC channel and the server's grant
  journal); the warning before Auto (`acknowledgeLocalAuto`); and the
  per-bot switch that made a bot ask a person before contacting another bot
  (`approvePeerComms`) with its approval cards; since v0.1.130 also the "Send
  on your behalf?" hold on a bot's outbound messages, the Ask a new bot was
  started on, and the "Allow once?" before a bot used this computer. A saved
  Custom level, grant
  marker or switch loads and drops; a write that names one, or the removed
  confirmation, is refused with 400 ([Access levels](#access-levels)).
- **Per-bot tool selection** (decided by the Organization Admin on
  2026-10-20, issue #47; root decision 0172 with its addendum of 2026-10-19):
  `toolScope` with its allow and deny selectors (`native:NAME`,
  `mcp:SERVER:NAME`), Settings → Tools, and every engine path that narrowed
  the native or MCP tools offered to one bot (Claude, Codex, the ACP engines
  with Grok, Pi, the API models), with their verification scripts. Every bot
  gets the tools the Environment provides; narrower access means a separate
  Environment. A bot's peers (who it may contact) stay: that is the team's
  shape, not access. A saved selection, in `bots.json`, the new-bot defaults
  or a team backup, loads and drops; a team file's `tools` is ignored with a
  warning; a write that names `toolScope` is refused with 400.
- **Own browser** (DEV-6673 M4a): the agent-browser daemons with their own
  headless Chrome and egress proxy, the `chrome` engine, My Chrome, browser
  profiles and saved site sign-ins, the live view and its relay, browser step
  evidence and uploads, the `agent_browser_*` tools and `restart_browser`,
  the browser MCP mount in every engine, `openmausbot browser install`, the
  browser settings and their UI (the Browser tab, profiles, logins,
  Record browser steps), the scripts that built and tested the browser bundle,
  and their documents. Bots work in the Environment browser
  ([above](#the-environment-browser)). Upstream's UI tests still drive the web
  app with agent-browser, from the test-only `scripts/testing/ui-agent-browser.ts`.
- **The Computer panel** (DEV-6673 task 212): upstream's right panel with its
  own live view of the screen (the local preview, Linux local control), its
  remote-desktop variant, the person's hand-back of the wheel, the sign-in
  banner it showed and the screen preview in the bot panel's Computer tab.
  The right panel Prohlížeč replaces it ([above](#the-browser-panel)).
- **Telemetry to upstream**: upstream's PostHog analytics, the welcome
  tour's name and e-mail form, the `@devs` bug report to the MausBot team
  (`report_bug`) with the recent log it attached, and the "Product updates by
  email" question in the web and desktop apps. `src/lib/analytics.ts` keeps upstream's
  function names as no-ops, so nothing is collected, stored or sent.
- **The seeded MausBot helper** (Organization Admin decision of 2026-10-28):
  upstream makes every place an undeletable "MausBot" bot with Chief-level
  tools at its first start, and adds one beside an existing install's bots on
  update. An Environment's bots are the ones its person or Organization makes
  (the Steward team, say), and MausBot stays the app's name, so the
  distribution makes none: a new place's first bot is an ordinary Chief
  (`Store.seedIfEmpty`), and no start adds a bot to an existing place. A
  `default-bot.json` a data dir may hold is read by nothing at start. The
  Team Cloud paths that would make a member's own MausBot stay as inert as
  Team Cloud itself. `server/lazurio-no-default-bot.e2e.test.ts`.

A write that names a removed setting (`PUT /api/config` with `box`, `vps`,
`localVm`, `composio`, `treg`, `mcpServers`, `features.sharedComputers`,
`browserEngine`, `browserProfiles`, `features.browser` or a removed new-bot
default, `approvePeerComms`, `toolScope` and the Custom level included) is
refused with 400 as a whole, never half-applied; a saved `config.json` that
still has one loads and drops it, and so does a `bots.json` with a bot's
`browser`, `browserProfile`, `recordBrowserSteps`, `vpsAlias`,
`appsFromCreator`, `xResearch` or `phoneApps`. Every bot and thread
write (`POST`, `PUT` or `PATCH` under `/api/bots`) whose body names
`acknowledgeLocalAuto`, `approvePeerComms`, `approvalGrant`, `toolScope` or
the Custom level, at its top or in its `settings`, is refused with 400 too:
the route table reads such a body through `refusingRemovedBotSettings`
(`server/lazurio-removed-config.ts`), which answers 400 before any route
changes anything.

Each area has a manifest in [`lazurio/removals/`](lazurio/removals): the
upstream files it deletes and changes (CI allows exactly those), the strings
no shipped source, catalog or document may contain any more
(`scripts/lazurio-removals.node-test.mjs`) and the API routes that must answer
404 on the running server (`server/lazurio-removals.e2e.test.ts`). A rebuild
on a new upstream tag re-applies each area by intent; the manifests say what
must stay gone. The Electron desktop app is not part of the distribution, so
its own Cloud, desktop-viewer and Cua driver code is left as upstream has it,
apart from what the server no longer answers (lending, Cloud files sync, the
product-updates question, published pages and the X research token); the
forbidden strings leave its own Cloud files (`electron/cloud-*`) out of the
scan.

## The Lazurio shell

**Decided on 2026-10-03 (the Lazurio shell decisions); in the overlay since
issue #16.** The overlay adds only a slot for the Lazurio
shell: the rail on the left, the column head (the Environment picker, the
Settings gear and the switch Chat · Apps · Automate) at the top of MausBot's
own sidebar, and the floating Buddy bubble. The shell is Web Components with
Shadow DOM (`<lazurio-rail>`, `<lazurio-column-head>`, `<lazurio-buddy>`)
defined by `/.lazurio/shell.js`, which the Environment's Launchpad serves on
this origin behind the Environment's gateway, with its data in
`/.lazurio/shell.json` (LazurioPlatform decision F36). MausBot knows nothing
of Lazurio's data and fetches nothing itself, apart from the Launchpad's
address and the language for a signed-out engine's card
([Engine sign-in](#engine-sign-in)), so a new rail, a new picker or new data
needs no release of this fork.

The slot is two upstream files, each its own line in
`allowed_upstream_changes`:

- `index.html`: `<script type="module" src="/.lazurio/shell.js" vite-ignore>`
  (Vite leaves the tag as it is and bundles nothing), `<lazurio-rail app="automate">` before
  `#root` (with `app`, a click on an Organization in the rail stays in Automate,
  root decision 0185 point 1) and `<lazurio-buddy>` after it, and
  `body > #root { box-sizing: border-box; padding-left: calc(var(--lazurio-rail-width, 0px) + env(safe-area-inset-left, 0px)); }`
  (padding, not margin, so the app never overflows past the right edge; the
  rail positions itself), the room the composer column keeps for Buddy's
  launcher ([below](#room-for-buddys-launcher)), and the shell's colour roles
  on `:root` ([below](#colours-of-the-shell)).
- `src/components/Sidebar.tsx`: `<lazurio-column-head active="automate">` as
  the first child of the sidebar's top bar, above upstream's own top row,
  which stays with all its controls, in the Simple and the full sidebar
  alike (upstream #3008; 0179 point 6: upstream's look and brand stay).

The release contract test checks both, so a rebuild on a new upstream tag
that loses the slot fails CI. The switch and the rail are plain links to the
Environment's other origins, so MausBot's router does not change. Nothing
renders outside Lazurio: without `/.lazurio/shell.js` the elements stay
undefined, the rail's width is 0, the composer keeps its full width and the
app behaves as upstream (the browser only logs the failed script). MausBot
itself is not renamed, and only the Environment skin recolours it
([below](#the-environment-skin)).

### Room for Buddy's launcher

**Decided on 2026-10-25 (LazurioPlatform decision F60, its addendum of
2026-10-25).** Buddy's launcher, a 58 px disc, stands 22 px from the window's
right and bottom edges in every app. While it is drawn, the shell sets
`--lazurio-buddy-clearance` on the document, the width the launcher takes
from the window's right edge:
`calc(58px + var(--lazurio-buddy-right, 22px) + env(safe-area-inset-right, 0px))`.
MausBot's composer column (`.chat-column-dock`, in a chat and in a room)
comes within 20 px of its pane's right edge, so the launcher would cover the
send button and the controls beside it. One rule in `index.html` keeps the
column out of that corner, as the rail's padding keeps `#root` clear of the
rail:

```css
#root .chat-column-dock { padding-right: clamp(0px, var(--lazurio-buddy-clearance, 0px) - (100% - var(--chat-column-max) - 2.5rem) / 2, var(--lazurio-buddy-clearance, 0px)); }
```

- **Only what the gutter leaves short.** On a wide window the column stops
  at its cap (upstream's `max-width: calc(var(--chat-column-max) + 2.5rem)`
  in `src/styles.css`) and centres, which leaves a gutter at its right. The
  column gives up as much of the clearance as that gutter leaves short: a
  column as wide as its pane ends the whole clearance short of the edge, a
  centred one with a gutter wider than the launcher keeps its width. `100%`
  is the pane's width for the cap and the padding alike.
- **The composer keeps its 20 px from the launcher**, as from the edge
  without it. Everything in the column moves with it: the composer and what
  stacks on it (attachments, queued messages, an approval) and, in a chat,
  the run card, a call bar and the jump to the latest message.
- **Unset, nothing moves.** Outside Lazurio, under a Platform before the
  addendum and wherever Buddy is not drawn, the padding is 0. A release of
  this fork can therefore go out before that Platform release, as the
  addendum's rollout order asks.

Known limits: the rule assumes the pane reaches the window's right edge.
With a side panel open (Prohlížeč, bot settings, the inspector, activity)
the column still gives up the clearance, while the launcher stands over the
panel's corner. In Advanced mode the backdrop behind the composer's lower
half stops where the room begins, so the transcript can show beside and
below the launcher, as it does around the composer in Simple mode. The
release contract test pins the rule, the cap it repeats and that nothing
upstream pads the column, so a rebuild that changes either fails CI.

### Colours of the shell

**Decided on 2026-10-04.** The shell's elements take the colours of the app
they sit in, through colour roles: custom properties the host sets on its
document root, which the elements' shadow roots inherit. `index.html` sets
them from the active skin's own tokens, and a skin is the `data-skin`
attribute on `<html>`, so the roles follow every skin, live:

| Role | MausBot token |
| --- | --- |
| `--lazurio-surface` (the rail, the column behind the head) | `--color-panel`, the sidebar |
| `--lazurio-ink`, `--lazurio-overlay-ink` | `--color-ink` |
| `--lazurio-ink-muted` | `--color-ink-secondary` |
| `--lazurio-line` | `--color-hairline` at 40 % over the panel |
| `--lazurio-line-strong` | `--color-hairline` |
| `--lazurio-hover` | `--color-raised` at 40 % over the panel |
| `--lazurio-selected` | `--color-raised` at 70 % over the panel |
| `--lazurio-control` | `--color-inset` |
| `--lazurio-raised` | `--color-raised` |
| `--lazurio-overlay` | `--color-menu` |
| `--lazurio-focus` | `--color-focus` |

The mixes are the sidebar's own (`hover:bg-raised/40`, `bg-raised/70`,
`border-hairline/40`). The rail is the sidebar's panel, so the two read as
one surface with no line between them; the sidebar has no left border. The
roles follow the Environment skin like any other skin. Nothing in MausBot
reads the roles, so outside Lazurio it looks exactly as upstream. The
release contract test checks the roles and that every token they read is
still declared by the skins, so a rebuild on an upstream tag that renames a
token fails CI.

### The Environment skin

**Decided on 2026-10-18 (root decision 0208).** A Lazurio Environment has
one colour theme, the Environment theme, chosen in Apps → Settings; Chat,
Apps and Automate follow it. The Environment's shell declares it in this
document as the design system's tokens (`--lz-*`, only names interface v1
promises): the light values, and the dark ones where the theme has them,
each with its `--lazurio-color-scheme`. MausBot follows it through one more
skin, **Environment**, added the way upstream adds a skin: one block in
`src/styles.css` and one line in `SKINS` (`src/lib/skins.ts`). The block
only names the tokens, in the roles Chat gives them, and every value falls
back to Midnight's, so without the shell the skin is Midnight:

| MausBot token | Environment theme token |
| --- | --- |
| `--color-app`, `--color-menu`, `--color-composer` | `--lz-surface` |
| `--color-panel`, the sidebar and so the rail | `--lz-paper` |
| `--color-card` | `--lz-gray-50` |
| `--color-raised`, `--color-inset`, `--color-control` | `--lz-gray-100` |
| `--color-raised-hover`, `--color-bubble-user`, `--color-hairline`, `--color-composer-ring`, `--color-scrollbar` | `--lz-line` |
| `--color-ink`, `--color-bubble-user-ink`, `--color-focus` | `--lz-ink` |
| `--color-ink-secondary`, `--color-ink-tertiary`, `--color-maus-line` | `--lz-ink-muted` |
| `--color-accent`, the solid controls | `--lz-accent-button` |
| `--color-accent-border` | `--lz-accent-button-hover` |
| `--color-accent-text`, the links | `--lz-accent` |
| `--color-accent-ink`, `--color-danger-ink`, `--color-success-ink` | `--lz-on-accent` |
| `--color-success`, `--color-danger`, `--color-warning` | `--lz-success`, `--lz-danger`, `--lz-warning` |
| `--code-color-scheme` | `--lazurio-color-scheme`, dark without it |

The type and corners stay Midnight's: the Environment theme is a colour
theme. Bots' name colours (`--identity-*`) follow the thread they sit on:
Midnight's in the block, like every fallback; with the theme's light values
Meadow's, the tones upstream fits to a white thread; and where the theme's
dark values apply (a dark device), Midnight's again. Two short rules after
the block set them, keyed on the theme's marks.

- **The default on an Environment.** When the shell declares the
  Environment theme it marks `<html data-lazurio-environment-theme>`: with
  the theme its origin remembers as soon as it runs (`index.html` loads it
  ahead of MausBot's own module), and on a browser's first visit once it read
  its document, announced as `lazurio-theme`. Where the mark is, the
  Environment skin is the default and the picker offers it as its first
  card. A browser that ran MausBot there before moves to it once, on its
  first load with the mark or on that announcement: `omb-skin` was written
  on every boot, so a stored skin cannot tell a pick from the default.
  `omb-skin-environment-moved` records the move, and a skin picked after it
  sticks. A Platform before decision 0208 marks only its tokens
  (`data-lazurio-theme`), without the theme's colour scheme; there nothing
  changes.
- **The picker is a personal override.** Another skin applies in this
  browser only, and the Environment card is the way back. A new Environment
  theme resets nobody's pick; the Environment skin shows it as soon as the
  shell declares it.
- **Light and dark.** MausBot has no light and dark of its own:
  `index.html` marks `<html data-lazurio-appearance="device">`, so where the
  theme has dark values, they follow the device. The Lazurio theme, the
  design system's, is light only for now, and so is the Environment skin on
  it.
- **Outside Lazurio** nothing marks the document: the Environment skin is
  neither the default nor offered, and MausBot looks as upstream. A stored
  Environment skin, from a backup or a load while the Launchpad is down,
  renders as Midnight and follows the theme again once the shell is back.

Its colours exist only at runtime, so upstream's checks that measure a
skin's values leave it out (`src/lib/faded-text.test.ts`,
`src/lib/bot-identity.test.ts`, `src/lib/user-bubble-tone.test.ts`,
`electron/skin-overlay.test.mjs`, `pnpm check:contrast`). The release
contract test checks that the block reads only promised names, each with
Midnight's value as its fallback, that nothing else in `src/styles.css`
reads the theme, and the mark in `index.html`;
`src/lib/environment-skin.test.ts` tests the default, the one-time move (also
on a first visit's announcement), a Platform that marks only its tokens and
the picker. Known limit: a Mermaid diagram already on screen keeps the
light or dark it was drawn in until it is drawn again, because upstream
redraws diagrams on a change of skin only. The Platform release that
declares the Environment theme goes out first (decision 0200), on Ring 0
first (decision 0204); a fork release before it changes nothing, since
without the theme's mark the skin is neither the default nor offered.

How to release, rebuild on a new upstream tag, what the overlay contains and
how Machines consume a release:
[`docs/operations/lazurio-fork-release.md`](docs/operations/lazurio-fork-release.md).

Agents working in this repository follow upstream's `AGENTS.md` for code and
verification, and this contract for branches, releases and the overlay.
Code, commits and pull requests are in English. Pull requests go to
`Lazurio/OpenMausBot`, never to `milind-soni/OpenMausBot` unless a change
is deliberately proposed upstream.
