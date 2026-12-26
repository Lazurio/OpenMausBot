# Lazurio OpenMausBot: releases

The release owner's bot dispatches the workflow as `immakermatty`. Pablo
(`lazurio-pablo`) independently reviews each release attempt in the GitHub
environment. The Organization Admin designated this account on 2026-12-20.
See [Dispatching a release](#dispatching-a-release) and [Approval](#approval).
Plans DEV-6632 and DEV-6673 in the Human and Machine Mission Control follow
Lazurio decision 0169.

`Lazurio/OpenMausBot` distributes upstream OpenMausBot's open-source edition
(`milind-soni/OpenMausBot`, Apache-2.0) as the headless server and web app
Lazurio Machines run for bot teams. This fork has its own releases and
[overlay](#overlay) on an exact upstream stable tag. See the [fork contract](../../LAZURIO.md)
and [web conversation links](../../LAZURIO.md#conversation-links).
The [desktop release procedure](../releasing.md) belongs to upstream.

## Release channel

GitHub Releases of this repository are the channel Lazurio Machines install
OpenMausBot from. Each release contains:

| Asset                                   | Purpose                                                          |
| --------------------------------------- | ---------------------------------------------------------------- |
| `openmausbot-<version>-linux-x64.tar.gz` | the server and web app for headless Linux x64 Machines           |
| `SHA256SUMS`                            | `sha256sum` over the final archive bytes                          |
| `release-evidence.json`                 | source commit, upstream base, archive sha256 and size, attestation |

The fork builds the archive with upstream's `scripts/build-npm-package.mjs`
and `npm pack`. It follows the npm layout with everything under `package/`
(`cli.js`, `dist-server/`, `dist/`, `skills/`, `lazurio/teams/`,
`package.json`, `LICENSE`, `README.md`), no `node_modules`, run with Node 24
or newer. The differences from the upstream npm tarball are the version in
`package/package.json` (the release version), the Lazurio overlay in the
code, `lazurio/teams/` with the Steward team file
(`package/lazurio/teams/steward.openmaus.json`), which an Environment imports
from the installed release, and no `enterprise/` layer: this fork ships the
open-source edition, because the Enterprise License forbids redistribution
and hosting for third parties. The same bytes also install with
`npm install -g ./openmausbot-<version>-linux-x64.tar.gz`.

The JavaScript is platform independent; `linux-x64` names the platform the
release is built and smoke-tested on and the only one Lazurio supports.

`release-evidence.json` (`schema_version: openmausbot.fork-release.v1`)
carries `source.commit`, `source.version`, `source.upstream_release`,
`source.upstream_base`, `artifact.archive.{name, sha256, size}` and the
archive attestation URL.

### Versions

The version is `X.Y.Z-lazurio.N`, tag `vX.Y.Z-lazurio.N`. `X.Y.Z` is the
upstream stable tag `main` stands on. `N` starts at 1 and grows with each
release on the same upstream base; a new upstream base starts again at `.1`.
`X.Y.Z-lazurio.0` is never released; only CI uses it.

The workflow refuses a version that is not higher than every published
Lazurio release, so the newest release is always the highest version.
Mind SemVer: `0.1.130-lazurio.1` is lower than `0.1.130`. Nothing in Lazurio
compares our versions with upstream's; do not install upstream npm releases
on Machines next to ours.

## How Machines consume a release

Machines installs a pinned [Lazurio release](#release-channel).
Check the [version and tag](#versions) against the pin. The latest upstream
tag, this branch and the version running in an Environment can all differ.
The npm commands in the packaged README describe upstream setup.

1. **Pin.** `{version, sha256, size, source_commit}`: `version` is
   `X.Y.Z-lazurio.N`, `sha256` and `size` are those of
   `openmausbot-<version>-linux-x64.tar.gz` as listed in `SHA256SUMS` and
   `release-evidence.json`, `source_commit` is `source.commit`.
2. **Fetch and verify.** Download
   `https://github.com/Lazurio/OpenMausBot/releases/download/v<version>/openmausbot-<version>-linux-x64.tar.gz`
   on the operator side. Before staging a download, the Machines runner
   checks its SHA-256 and size against the pin and verifies the GitHub
   attestation against `Lazurio/OpenMausBot`. Stop on any mismatch or
   failed verification. See [Verifying a published release](#verifying-a-published-release)
   for the manual checks. Transfer only the verified archive.
3. **Install.** Unpack into a versioned directory, for example
   `~/.local/share/lazurio/mausbot/versions/<version>/`, with
   `--strip-components=1`. Every member is a regular file or directory under
   `package/`; refuse anything else. Check that `package.json` reports
   `<version>`. Node 24 or newer comes from the Machine toolchain.
4. **Run.** One user unit, `mausbot.service`, running
   `node <versions>/<version>/cli.js serve --no-pair --port 4102 --data-dir <home>/.openmausbot`
   with:
   - `OMB_WEBHOOK_PORT` set explicitly. The webhook listener otherwise takes
     `port + 1` (4103), which Machines has not reserved.
   - `OMB_DEFAULT_BOT_CWD` set to the Lazurio Folder of the Machine
     operator, so new bots start there (see Overlay).
   - `PATH` including `~/.local/bin`, so the server finds the signed-in
     `codex` and `claude` CLIs of the same user, as T3 does, and its bots
     find `lazurio` and `agent-browser`.
   - the user unit's own `XDG_RUNTIME_DIR` and `HOME`, where the bots'
     strips (`$XDG_RUNTIME_DIR/lazurio-browser/holders/bot-<id>.json`) and
     the Platform's CLI (`~/.local/bin/lazurio`) are. Never
     `AGENT_BROWSER_CONFIG`, `AGENT_BROWSER_SOCKET_DIR` or
     `AGENT_BROWSER_NAMESPACE`: the bots' sessions must meet the Platform's
     hub and idle limit (contract C7).
   - optionally `OMB_ENVIRONMENT_LABEL` (`<Organization> / <machine>`).
   - optionally the GitHub intake (`OMB_GITHUB_INTAKE=1`,
     `OMB_GITHUB_INTAKE_BOT` and its scope settings), with `gh` signed in
     as the same user; see
     [`docs/lazurio-github-intake.md`](../lazurio-github-intake.md).
   - optionally the WhatsApp intake (`OMB_WHATSAPP_INTAKE=1` and its
     settings), with wacli installed and paired as the same user; see
     [`docs/lazurio-whatsapp-intake.md`](../lazurio-whatsapp-intake.md).

   The server always listens on `127.0.0.1` only. The gateway serves it at
   `https://mausbot.<vm>.<org>.lazurio.io/` and must require the
   workspace sign-in before proxying: OpenMausBot trusts a loopback request
   without forwarding headers as its owner. A browser, even one on the same
   Machine, is never the owner by itself (upstream #2930); it pairs.
5. **Update.** OpenMausBot has no in-app updater for this channel
   (`selfUpdate: "operator"`). A Machine moves to a new release when its pin
   in Machines moves; stop the unit, install the new version directory,
   point the unit at it and start it. Keep the data directory. Pins only
   move forward. OpenMausBot migrates `~/.openmausbot` in place and an older
   build may be unable to read it afterwards. Back up the data directory
   before the first start on a new upstream base. If the update fails,
   [repair forward](#no-rollback-repair-forward).

Person-question qualification uses `server/lazurio-person-questions*.test.ts`
and `server/lazurio-waiting-routines.test.ts`. The CLI and HTTP fixtures never
call an installed T3 or a live bot. After Ring 0 acceptance, prove one real
consumer asking in T3 and receiving the person's answer before retiring its
local workaround. An Environment without T3 keeps the source question and
reports `ask-person-unavailable`; do not invent a second chat service.

## Overlay

`main` is an exact upstream stable tag and on top of it only these commits:

| Commit                                                            | Why Lazurio needs it                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lazurio: ship the open-source edition, without enterprise/` | `enterprise/` is under the OpenMausBot Enterprise License, which forbids redistribution and hosting for third parties (issue #35). Removes the folder; `lazurio/vitest.config.mjs` skips the three upstream tests that read its source. Lazurio-only. |
| `release: Lazurio distribution on upstream v0.1.130` | This runbook, `LAZURIO.md`, `scripts/lazurio-release-archive.sh`, the contract and CI-scope tests and the workflows `lazurio-fork-ci.yml`, `lazurio-archive.yml` and `lazurio-release.yml`. |
| `test(team-messages): Marco's assistant reads a fixed clock, so his Thursday slot is still ahead (#3850)`, upstream's `d915c2d8a` cherry-picked with its author, and the `lazurio: …` commit before it that allows it | Upstream v0.1.130's `server/host/team-messages.test.ts` gives Marco's assistant a busy slot on 2026-10-29 14:00–15:00 UTC but lets it read the real clock, so since that slot passed the test fails on every run, and with it the Linux vitest shard of every pull request and of `main`. Upstream fixed the test after v0.1.130 (milind-soni/OpenMausBot#3850): the assistant gets a fixed clock two days before the slot. The backport is that commit unchanged, test-only; the server does not change. Dropped at the next upstream refresh, whose tag contains it, together with its line in `allowed_upstream_changes`. |
| `lazurio: agents read how Lazurio shapes MausBot first` | The principles in [`LAZURIO.md`](../../LAZURIO.md#how-lazurio-shapes-mausbot) (one Environment is one computer, Full access for every bot, shared sign-ins, bots in their own tabs of the Environment browser) are what every Lazurio change here serves. A pointer at the top of upstream's `AGENTS.md` and a Lazurio `CLAUDE.md` that loads it, so Codex and Claude Code agents read them before upstream's notes. Lazurio-only; never proposed upstream. |
| `server: OMB_DEFAULT_BOT_CWD on every path that creates a bot` | Bots in a Lazurio Environment start in the Lazurio Folder, read its `AGENTS.md` and work in its worktrees (decision 0169). Applies to every creation path, through the Store's `createBot` and `applyTeamSetup`; a request that names a folder, or explicitly none, decides for itself; an unusable value stops the server at start. Unset keeps upstream behaviour. Upstream-friendly; propose it upstream. |
| `server: GitHub intake, model-free pull request triggers for a bot` | Lazurio Environments hand GitHub review and publication work to a bot team without a model polling (decision 0169). Off unless `OMB_GITHUB_INTAKE=1`. Lazurio-only files, `WebhookManager.deliver()` and a route module that `server/index.ts` builds, pushes into `ROUTES`, starts and stops; see [`docs/lazurio-github-intake.md`](../lazurio-github-intake.md). Upstream-friendly apart from the Lazurio publish marker. |
| `lazurio: Steward team for the GitHub intake` | The team Lazurio Organizations run behind the intake: leader Henry (Chief of Staff, delegating through `coordinate_bots`) and three workers with exact-head review and explicit-publication rules, as a portable team file (`lazurio/teams/steward.openmaus.json`) the archive ships. Lazurio-only; never proposed upstream. |
| `lazurio: the Lazurio shell slot, rail, column head, Buddy and colour roles` | The Lazurio shell's rail, column head and Buddy in an Environment (the Lazurio shell decisions of 2026-10-03), in the colours of the active skin (2026-10-04): `index.html` and one element in `src/components/Sidebar.tsx`; see [`LAZURIO.md`](../../LAZURIO.md#the-lazurio-shell). Outside Lazurio nothing renders and nothing reads the colour roles. Lazurio-only; never proposed upstream. |
| `lazurio: the Environment skin follows the Environment theme (0208)` | One colour theme per Environment, which Chat, Apps and Automate follow (root decision 0208). One more skin, added the way upstream adds a skin (its block in `src/styles.css`, its line in `src/lib/skins.ts`), names the theme's tokens that the shell declares, with Midnight's values as fallbacks. It is the default and offered only where the shell marks the Environment theme on the document (a Platform with decision 0208), each browser there moves to it once, and `index.html` lets the theme's dark values follow the device. Upstream's checks that measure a skin's values leave it out. See [`LAZURIO.md`](../../LAZURIO.md#the-environment-skin). Outside Lazurio nothing changes. Lazurio-only; never proposed upstream. |
| `lazurio: guards for the upstream features removed from the code` and the `lazurio: remove …` commits after it (DEV-6673 M3) | What contradicts the Lazurio model is removed from the code, not hidden (issue #35): MausBot's own integrations, sign-ins, computers, MausBot Cloud purchase and account, and telemetry to upstream, plus the browser build's decorative window dots. One manifest per area in `lazurio/removals/` names the upstream files it deletes and changes and what must stay gone; see [`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-removes). Lazurio-only; never proposed upstream. |
| `lazurio: a signed-out engine sends the person to the Environment settings` and the `lazurio: remove …` sign-in commits after it (DEV-6673) | Engines sign in only through the Environment's own CLI logins, connected in the Launchpad's Environment settings, as for T3 Code (Organization Admin, 2026-10-19). A signed-out engine's card links to Getting started of the current Environment's Launchpad (from the shell's document) and checks the login again; the ChatGPT plan and Antigravity engines and added Claude accounts, MausBot's last own sign-ins, are removed. See [`LAZURIO.md`](../../LAZURIO.md#engine-sign-in). Outside Lazurio the card is upstream's. Lazurio-only; never proposed upstream. |
| `server: routines and webhooks from the openmausbot command and its MCP server` and the two DEV-6676 commits after it (`lazurio: agents and Buddy manage automations …`, `docs: call the page … Automations`) | Buddy and the other agents of an Environment manage MausBot's automations as a person does on its Automations page, from the command line of every Environment they reach (the Environment is the boundary, Lazurio decision 0172; the server trusts a caller on its computer as its owner): `openmausbot routine`, `webhook` and `bot list\|show`, each calling the same operation as a new MCP tool, which uses the app's own `/api/routines` and `/api/webhooks`. A webhook's secret is printed only with `--show-secret`, or saved to a `0600` file. `scripts/mcp-server.ts` only lists and dispatches the tools of `scripts/mcp-automations.ts`. See [`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-adds). Upstream-friendly; propose it upstream. |
| `lazurio: a hosted server runs every bot at Full like any other` and the three commits after it (DEV-6673) | Every bot runs at Full by default and nothing gates it, as T3 Code runs `full-access` (root decision 0172 with its addendum of 2026-10-19): no hosted Ask default or operator flag for Full, the levels are T3 Code's four (Custom and the desktop grant are removed), no warning before Auto, and no approval before a bot contacts another. Saved values load and drop; writes naming them are refused. Manifest `lazurio/removals/e-full-access.json`; see [`LAZURIO.md`](../../LAZURIO.md#access-levels). Lazurio-only; never proposed upstream. |
| `lazurio: every bot gets the Environment's tools; per-bot tool selection is removed` and the two commits after it (DEV-6673) | Access is shared, never split per bot (issue #47; root decision 0172 with its addendum of 2026-10-19): `toolScope`, Settings → Tools and every engine path that narrowed the tools offered to one bot are removed, so every bot gets the native and MCP tools the Environment provides. A bot's peers stay. Saved selections load and drop, a team file's `tools` is ignored with a warning, and writes naming `toolScope` are refused. Manifest `lazurio/removals/e-tool-scope.json`; see [`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-removes). Lazurio-only; never proposed upstream. |
| `lazurio: vendor the Environment browser contract …`, `lazurio: each bot's strip holds its own tabs …`, `lazurio: bots work in the Environment browser; remove MausBot's own browser …` and the `lazurio: remove …` browser commits after them (DEV-6673 M4a) | A Lazurio Environment has one browser, and a bot works in it like a T3 Code thread (root decision 0191 points 34 and 41–43): its own session `bot-<id>`, its own window from `lazurio browser window`, Lazurio's `agent-browser` from its shell. The server keeps each bot's strip (`holders/bot-<id>.json`) with the Platform's vendored contract module (`lazurio/browser-contract/`, below) and lets the tabs go when a bot is archived or deleted. MausBot's own browser (agent-browser daemons with their own Chrome, the `chrome` engine, My Chrome, profiles, saved sign-ins, the live view, egress, browser tools, the browser CLI and UI) is removed; `lazurio/removals/e-browser*.json`. See [`LAZURIO.md`](../../LAZURIO.md#the-environment-browser). Lazurio-only; never proposed upstream. |
| `lazurio: the right panel Prohlížeč shows a bot's tabs …` and `lazurio: remove the Computer panel …` (DEV-6673 task 212) | People see a bot's tabs and work in them with the bot in MausBot's right panel, through the Platform's view, as in a T3 Code thread's right panel (root decision 0191 points 13, 34 and 41): the strip from the server (`GET /api/bots/<bot>/browser`), Nová karta (`<lazurio-new-tab>`) and × with Vrátit through `POST …/browser/hold` and `/release`, the bot's header button in every mode, the panel opening by itself on a tab the bot's session newly opens (the `lazurio-browser-tab` event) and on a sign-in in its tab, also in rooms, a link to a tab opening the panel there, and a Lazurio account sent to the person's own browser. Upstream's Computer panel with its own live view is removed; `lazurio/removals/f-computer-panel.json`. See [`LAZURIO.md`](../../LAZURIO.md#the-browser-panel). Lazurio-only; never proposed upstream. |
| `lazurio: remove MausBot's own control of this computer …` and the commits after it (DEV-6673 task 214) | Bots no longer control the screen of the machine MausBot runs on: the Cua-based local computer, the person's control lease, the computer wait and park queue, screen frames, the `local` place, the Cua build and smoke scripts and the companion's computer access and viewer relay are removed; `lazurio/removals/g-local-computer.json`. Bots work in their shell and the Environment browser, and control the programs on the Environment's screen through the Environment's Computer Use, the `computer` tools LazurioPlatform registers for every agent (Operator decision of 2026-10-21); MausBot keeps no computer machinery of its own. See [`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-removes). Lazurio-only; never proposed upstream. |
| `server: openmausbot bot create, update and model, and a bot's instructions in the MCP tools` and the commit after it (`lazurio: agents and Buddy make and change bots …`) (DEV-6676, issue #55) | Buddy gives his own work to MausBot bots and uses the CLI first (Lazurio decision 0210, addenda of 2026-10-20), so making a helper bot must not need the MCP server attached: `openmausbot bot create`, `bot update` and `bot model` each call the MCP tool that does the same (`create_bot`, `update_bot_profile`, `set_bot_model`), so a bot the CLI makes is the same record as one MCP makes. The CLI's prompt is the bot's instructions (its SOUL.md, Instructions in the app), so `create_bot` and `update_bot_profile` take `instructions` too, through the app's own `POST /api/bots` (`settings.soul`) and `PATCH /api/bots/:id`; that is six more lines of `scripts/mcp-server.ts` in the file-size ratchet. See [`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-adds). Upstream-friendly; propose it upstream. |
| `lazurio: Claude bots get the Environment's MCP servers; the switch that left them out is removed` (DEV-6673) | Bots get the MCP servers the Environment registers for every agent, Executor and Computer Use among them (LAZURIO.md principles 3 and 5). Codex bots read `~/.codex/config.toml` themselves; a Claude bot's isolated turn gets the user scope of `~/.claude.json` forwarded with the project's `.mcp.json` (Claude Code 2.1.306 reads that scope only with the `user` setting source, which would also bring the person's settings and hooks). Upstream's switch "use my Claude Code MCP servers" (`features.claudeUserMcp`) is removed: saved values drop, writes are refused. Manifest `lazurio/removals/a-integrations.json`; see [`LAZURIO.md`](../../LAZURIO.md#in-a-lazurio-environment). Lazurio-only; never proposed upstream. |
| `lazurio: the Environment pairs the browser, and a connected one goes straight in` (DEV-6673 M2) | The Environment pairs every browser its gateway's admission lets in, as for Lazurio's T3 Code (Organization Admin, 2026-10-17). A signed-out browser on any page of the app (`/`, a conversation's `/c/<threadId>`) or on `/pair` fetches `GET /.lazurio/mausbot/pairing`, which the gateway sends to the Launchpad, and redeems the one-time code it answers with (`src/lib/lazurio-self-pairing.ts`); any other answer, such as a plain OpenMausBot's own page, leaves the pairing page as it was. A browser that is already connected and opens a Launchpad pairing link (`/pair#code=…`) gets the app at once, the link's code unused. Two `// Lazurio overlay` lines in `src/main.tsx`; nothing on the server. |
| `lazurio: the composer keeps room for Buddy's launcher in the bottom-right corner` (DEV-6676) | Buddy's launcher stands 22 px from the window's right and bottom edges in every app (LazurioPlatform decision F60, addendum of 2026-10-25), and while it is drawn the shell sets `--lazurio-buddy-clearance`, the width it takes from the right edge. One rule in `index.html` pads the composer column (`.chat-column-dock`, in a chat and in a room) by as much of that width as the gutter of the column's centred cap leaves short, so the send button and the controls beside it stay clear; unset, the padding is 0 and nothing moves. See [`LAZURIO.md`](../../LAZURIO.md#room-for-buddys-launcher). Lazurio-only; never proposed upstream. |
| `lazurio: an Environment's loopback dispatch keeps the owner's trust …` | The calls an Environment's automation makes to its own MausBot over loopback (health, bots, a task, a message, the GitHub intake, the Environment descriptor) keep working without forwarding headers, Origin or a session; `server/lazurio-loopback-dispatch.e2e.test.ts` pins them. |
| `web: a conversation's own address, /c/<thread id>, kept through pairing` (DEV-6676, issue #67) | Buddy names a bot to the person as „bot <Name>“ and links it to the bot's work (Organization Admin, 2026-10-26), but the web app had no address for a conversation: only the desktop app's `openmausbot://thread/…` links reached `openChatLink`. `/c/<threadId>` on MausBot's origin opens that conversation through the same navigation once the bots have loaded, then leaves the address bar at `/`; `pairedDestination` keeps the address through the pairing page, writing it from the thread id so pairing never leads off the origin; an unknown id gets the existing notice that the conversation is gone. The link is built from `run --json`'s `threadId` and the Environment's MausBot origin (Buddy GEN3's Delegace built it so; it has left LazurioPlatform). Nothing on the server: its page fallback already serves the app at any path. A real Chrome opens it on the built app in `scripts/testing/conversation-address.e2e.test.ts` (`OMB_UI_E2E=1`). See [`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-adds). Upstream-friendly; propose it upstream. |
| `lazurio: the distribution seeds no MausBot helper bot` (Organization Admin decision of 2026-10-28) | An Environment's bots are the ones its person or Organization makes; the server adds no undeletable "MausBot" helper with Chief-level tools, on a first start or on update, and a new place's first bot is an ordinary Chief ([`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-removes), `lazurio/removals/i-default-bot.json`). |
| `lazurio: no background AI test messages unless OMB_AI_CHECKS=1` (Organization Admin decision of 2026-10-28) | An Environment sends its engines no background test messages and moves no default model by them, whatever the Machines release sets; `OMB_AI_CHECKS=1` turns them on ([`LAZURIO.md`](../../LAZURIO.md#what-the-overlay-adds)). |
| `lazurio: Steward team 1.1.2 blocks only real defects, reviews in one pass and removes its worktrees` and the commits after it (Organization Admin decision of 2026-10-30) | The shipped team's shared instructions: changes are requested only for a real defect, everything else is a non-blocking note in the approval's review body, every finding goes into one review grouped as "Blocking" and "Non-blocking", and a finding outside the pull request's purpose becomes an issue; each worker keeps exactly one clone of a repository that is not in the Lazurio Folder, outside the Folder, and removes the pull request's worktree and local branch when the work ends, unless the worktree holds commits or changes that are not pushed, which the worker keeps and reports ([`docs/lazurio-github-intake.md`](../lazurio-github-intake.md)). The server does not change. Lazurio-only; never proposed upstream. |
| `lazurio: Henry profile, one versioned source and one command that deploys it` (Organization Admin decision of 2026-12-23) | `lazurio/teams/henry-profile.mjs` and `henry.profile.json`, shipped beside the Steward team file, bring an already imported team to the shipped texts ([`docs/lazurio-henry-profile.md`](../lazurio-henry-profile.md)). The server gains one admin-scoped request, `POST /api/lazurio/team-texts` (`server/routes/lazurio-team-texts.ts`, one import and one `ROUTES.push` in `server/index.ts`): it replaces the team's texts in one step, only while the team is idle and every replaced text is still the one the caller read. A server without it is left unchanged. Lazurio-only; never proposed upstream. |
| `server: the GitHub intake counts a verdict only after the head's last change and answers each explicit review request once` (issue #72) | A Lazurio pull request counts only a verdict submitted after its head commit, and a reviewer asked again on an unchanged head must review again. GitHub carries an `APPROVED` onto a new head whose diff did not change and keeps its `submitted_at`, and the intake counted any verdict whose `commit_id` matched the head, so a re-requested review never ran. A verdict now counts only when submitted after the head's committer date and its latest force push; a `review_requested` event newer than the verdict queues one re-review, keyed by the event's id through the intake key and the webhook's delivery receipt; only that delivery answers it. Nothing is queued while native work of the pull request is in flight, found also in the server's native queue, so a lost state file does not start a concurrent review. Lazurio-only files (`server/github-intake*.ts`, `server/routes/github-intake.ts`, `docs/lazurio-github-intake.md`) and the server's runs passed to the intake on its existing line of `server/index.ts`; see [`docs/lazurio-github-intake.md`](../lazurio-github-intake.md#verdicts-and-explicit-requests). Upstream-friendly apart from the Lazurio publish marker, like the intake. |
| `lazurio: WhatsApp intake, model-free WhatsApp group triggers for a support bot (DEV-6691)` | A support bot in an ordinary MausBot server answers in the WhatsApp groups its operator maps (Organization Admin decisions of 2026-10-30: the bot lives in the existing server, replies on its own when tagged, and a model-free guard stops a reply that names another client). Off unless `OMB_WHATSAPP_INTAKE=1`. Lazurio-only files (`server/whatsapp-intake*.ts`, a route module and `server/testing/whatsapp-intake-fixture.ts`) wired like the GitHub intake: `server/index.ts` builds it, pushes its routes, subscribes it to the runtime events, starts and stops it, and `scripts/control-omb.ts` starts it in a verification fixture only on a fake wacli its caller hands over, never on the launcher's own `OMB_WHATSAPP_INTAKE*` settings. Checked against wacli v0.25.1. See [`docs/lazurio-whatsapp-intake.md`](../lazurio-whatsapp-intake.md). Lazurio-only. |
| `server: the GitHub intake tells the pull request, once per head, that its review run ended without a verdict` (issue #85) | A delivered review run that ends without a current-head verdict is `needs_recovery`, and nothing on the pull request told its author why no verdict came (Lazurio decision 0103, addendum of 2026-10-31: an intake that does not take a request says why in the pull request, once). The intake posts one conversation comment as the account, signed with the target bot's name like the team's reviews: the head the run was for, and that the author can push a new head or ask the person responsible for the persona to start the review again. One per head, kept as a `notified` record in the intake state across polls and restarts, and without that record (pruned, or the state file lost) the account's own earlier comment for the head on the pull request counts, and a conversation of 1 000 comments or more, which cannot be read completely, gets none; a comment GitHub refuses changes nothing else and a later poll posts it. The status counts the pull requests in `needs_recovery` (`needsRecovery`). The intake never starts the review again itself. To keep `server/github-intake.ts` within its line in the file-size ratchet, its `gh` runner moves unchanged into `server/github-intake-gh.ts`. Lazurio-only files (`server/github-intake*.ts`, `server/routes/github-intake.ts`, `docs/lazurio-github-intake.md`); see [`docs/lazurio-github-intake.md`](../lazurio-github-intake.md#what-the-bot-receives). Upstream-friendly apart from the Lazurio publish marker, like the intake. |
| `server: the GitHub intake hands over a deployment the account must approve` (issue #88) | Lazurio decision 0218 (addendum of 2026-11-01) makes being a required reviewer of a GitHub Environment the third handoff between agents, and Pablo approves the releases of Lazurio lines through it. With `OMB_GITHUB_INTAKE_DEPLOYMENTS` naming exact repositories, the intake reads their runs waiting for a deployment and hands each environment the account may approve to the team once, keyed by run and environment id through the intake key and the webhook's delivery receipt. It never hands over a run the account started, drops a run that no longer waits, and reports `needs_recovery` when the native run ended while the deployment still waits. The webhook's instructions move to `server/github-intake-prompts.ts`, and an existing intake webhook gains the event type. Lazurio-only files (`server/github-intake*.ts`, `docs/lazurio-github-intake.md`); see [`docs/lazurio-github-intake.md`](../lazurio-github-intake.md#deployment-approvals). Upstream-friendly apart from the Lazurio publish marker, like the intake. |
| `server: the GitHub intake hands over each attempt of a waiting release with the facts it is checked against` (issue #92) | Lazurio decision 0218 as the Organization Admin decided it on 2026-11-03: the release owner's bot dispatches a release line's release and the persona account approves it after checking the logged inputs. The intake hands each attempt of a waiting run over once, keyed `deployment:<repo>:<run id>:<attempt>`, with what the team checks: the workflow file, the default branch and its tip, every job of the attempt and the inputs the job `Verify source and version` logged in its first step's `env:` block. It never hands an attempt over without them, records `approved`, `rejected` or `ended` from the review whose comment starts with `Run <id> attempt <n>:`, and counts the attempts in the status. The webhook's instructions say when to approve, reject or leave a run waiting. A native approval run no longer counts as work on every pull request. To stay within the file-size ratchet, the publish-marker parser moves unchanged into `server/github-intake-marker.ts`. Lazurio-only files (`server/github-intake*.ts`, `docs/lazurio-github-intake.md`); see [`docs/lazurio-github-intake.md`](../lazurio-github-intake.md#deployment-approvals). Upstream-friendly apart from the Lazurio publish marker, like the intake. |
| `release: one account dispatches a release and the other approves it, agents may do both` | Lazurio decision 0218, second addendum of 2026-11-01, separates dispatch and approval in the GitHub environment with `prevent_self_review`. See [Dispatching a release](#dispatching-a-release) and [Approval](#approval) for the current accounts. Runbook only. Lazurio-only. |
| `release: the release owner's bot dispatches a release and the persona approves it after checking the logged inputs` | The Organization Admin's decision of 2026-11-03 on Lazurio decision 0218: the bot that owns a release posts a `Release dispatch request:` comment with the exact `gh workflow run` command, dispatches it under the Organization Admin's account, and the persona approves it in `lazurio-openmausbot-release` after its GitHub intake verified the workflow, the dispatcher, the tip of `main`, green jobs and the logged inputs against the request (#92). `prevent_self_review` stays. Runbook only; see [Dispatching a release](#dispatching-a-release) and [Approval](#approval). Lazurio-only. |
| `lazurio: use direct Codex sign-in for bots` | Decisions 0169 and 0181. Keep the official CLI login check and upstream selection for ordinary Codex models. Omit superseded changes e2db46473 and 2f5045678 when rebuilding. Verify sign-in, signed-out behavior and continuity of an existing task before rollout. |
| `lazurio: clarify the account limit per provider` | Decision 0181. Preserve the per-provider limit and manual account switching in `LAZURIO.md` when rebuilding. Documentation only. |

Drop a commit as soon as upstream offers an equivalent. Upstream files the
overlay changes are listed in `allowed_upstream_changes` in
`lazurio-fork-ci.yml`; each entry is a reviewed decision, and CI fails on a
change to any other upstream file. New Lazurio files need no entry. Versions
are stamped only at build time by `scripts/lazurio-release-archive.sh` and
never committed.

New bots start on Full access, upstream's default (#2808); the overlay keeps
it on every server and removes upstream's gates before it
([`LAZURIO.md`](../../LAZURIO.md#access-levels)).
A browser pairs without a typed code only where the Environment gives it one (`GET /.lazurio/mausbot/pairing`); elsewhere it pairs with a code as upstream's does.

### The Environment browser contract

`lazurio/browser-contract/` is the Environment browser's contract module of
one LazurioPlatform release (decision F50 there), vendored by digest:
`node scripts/lazurio-vendor-browser-contract.mjs <tag>` downloads that
release's shell artifact and attestation bundle, verifies the attestation
against the Platform's release workflow at that tag and the repository's and
owner's immutable ids, checks `artifact.json` and every digest, and writes the
contract's files with their MIT `LICENSE`, the release's `NOTICE` and
`provenance.json`. The server bundle inlines the module, so the release
archive ships its `LICENSE` and `NOTICE` as
`package/LICENSES/lazurio-browser-contract/` (listed in the package's
`files`), and the archive check compares them with the vendored ones. A bump
is a reviewed pull request made by that command;
nothing there is edited by hand. `scripts/lazurio-browser-contract.node-test.mjs`
checks the bytes against `provenance.json` and runs every vector of the
release on each CI run. `BROWSER_CONTRACT_RELEASE` in
`server/lazurio-environment-browser.ts` names the same release (a test
checks it). Bump it when a new Platform release changes the contract, and
release MausBot only after that Platform release runs on every Environment
with a browser (F50 point 7).

## When to release

- **New upstream stable** (`milind-soni/OpenMausBot` tagged `vX.Y.Z` with a
  GitHub Release that is not a pre-release): rebuild the overlay on the new
  tag (next section) and release `X.Y.Z-lazurio.1`.
- **A fix or change of the overlay** on the same base: after it lands on
  `main`, release the next `-lazurio.N`.
- Never release upstream's `main`, a pre-release or anything other than
  `main`.
- Pull requests into `main` merge by rebase only, without a merge commit;
  release and CI refuse a merge commit above the upstream tag.

Upstream tags its releases on a release branch, so an upstream tag is often
not an ancestor of upstream `main`. That is expected: the distribution
follows the tag, never upstream `main`.

## Rebuilding on a new upstream tag

`main` is a rolling distribution patch-stack, like `Lazurio/t3code`. The old
`main` is never merged or replayed wholesale. The Steward prepares the
candidate branch, checks and exact SHAs; only the Organization Admin, or
their Task Agent on an explicit instruction bound to both SHAs, replaces
`main`, using the `OrganizationAdmin` bypass of the main ruleset. Everyone
else stays blocked by `non_fast_forward`.

1. Create a candidate branch from the exact upstream stable tag. Carry each
   overlay commit over by intent (`git cherry-pick`, or by hand) and shrink
   the overlay by whatever upstream now covers.
2. In `lazurio-fork-ci.yml`, update `UPSTREAM_TAG`, `UPSTREAM_SHA` and the
   `X.Y.Z-lazurio.0` version of the `archive` job. The contract test checks
   that they agree.
3. Review `allowed_upstream_changes`: remove files the overlay no longer
   changes; add a file only as a reviewed decision with its reason. Re-apply
   each removal in `lazurio/removals/` by intent on the new tag and refresh
   its `files` and `changes`; its `forbidden` strings and `routes` say what
   must stay gone, so new upstream code for a removed feature fails the
   removals contract test.
4. Open a pull request and wait for a green `Lazurio Fork CI`. A rebuild
   never contains the old `main`, so GitHub reports the pull request as
   conflicting and starts no `pull_request` workflow for it. Dispatch the
   check on the candidate branch instead; its run reports on the exact head:

   ```bash
   gh workflow run lazurio-fork-ci.yml --repo Lazurio/OpenMausBot --ref <candidate branch>
   ```

   Hand the Admin the exact old `main` (`expected_old_main`), the exact new
   head (`candidate_head`) and the link to the green run.
5. Before `main` moves, the current `main` must be captured by a published
   **immutable** `v…-lazurio.N` release; no other tag counts:

   ```bash
   expected_old_main="$(git ls-remote https://github.com/Lazurio/OpenMausBot.git refs/heads/main | cut -f1)"
   capture="$(gh release view --repo Lazurio/OpenMausBot --json tagName --jq .tagName)"   # the latest release
   test "$(gh api "repos/Lazurio/OpenMausBot/git/ref/tags/$capture" --jq .object.sha)" = "$expected_old_main"
   test "$(gh api "repos/Lazurio/OpenMausBot/releases/tags/$capture" --jq .immutable)" = true
   ```

   If the latest release does not point at the current `main`, release it
   first. Then the Admin replaces `main`:

   ```bash
   git push --force-with-lease="refs/heads/main:$expected_old_main" \
     https://github.com/Lazurio/OpenMausBot.git "$candidate_head:refs/heads/main"
   ```

   A failed lease means a concurrent change. Never retry it automatically.

6. Release `X.Y.Z-lazurio.1` from the new `main` as below. Back up
   `~/.openmausbot` on each Ring 0 Machine before it starts the new base:
   upstream migrates it in place, with no way back to an older build.

## One-time setup of the fork (before the first release)

This section records the original setup. Do not repeat it for an update or
apply its permissions to another repository.

The fork was created on 2026-09-29 as an exact copy of upstream `main`, with
no Lazurio commit, tag, release, ruleset or environment. The first overlay
comes in as a candidate branch on `v0.1.91`, exactly like a rebuild. Only the
Organization Admin can do these steps; the order matters.

1. **Allow the patch-stack for this repository.** The Human and Machine
   `AGENTS.md` names `Lazurio/t3code` as the only repository whose `main` may
   be replaced. Extend that exception to `Lazurio/OpenMausBot` (a reviewed
   change of that `AGENTS.md`) before step 4.
2. **Actions.** Enable Actions on the fork (Actions tab: GitHub keeps fork
   workflows off until then), then immediately disable every upstream
   workflow; see Automation boundary. Until they are disabled, a push to
   `main` or a tag would let upstream's `docker.yml` publish
   `ghcr.io/lazurio/openmausbot`.
3. **Candidate CI.** `Lazurio Fork CI` must be green on the candidate pull
   request (re-run it after step 2).
4. **Replace `main`.** The old `main` needs no release capture this one
   time: it carries no Lazurio commit, it is upstream's own commit
   `415bdb684dc66fd37165bef38c9e6122921b41fd`, which stays in upstream's
   public history. Prove that instead, then swap:

   ```bash
   expected_old_main=415bdb684dc66fd37165bef38c9e6122921b41fd
   candidate_head=<exact head of the candidate pull request>
   test "$(git ls-remote https://github.com/Lazurio/OpenMausBot.git refs/heads/main | cut -f1)" = "$expected_old_main"
   git fetch https://github.com/milind-soni/OpenMausBot.git refs/heads/main
   git merge-base --is-ancestor "$expected_old_main" FETCH_HEAD
   git push --force-with-lease="refs/heads/main:$expected_old_main" \
     https://github.com/Lazurio/OpenMausBot.git "$candidate_head:refs/heads/main"
   ```

   GitHub then shows the candidate pull request as merged.
5. **Protect `main`.** A branch ruleset on `main`: pull request required,
   merge method `rebase` only, `required_linear_history`, `non_fast_forward`
   with bypass only for `OrganizationAdmin`, required check
   `Overlay, typecheck and lint`. Allow only rebase merging in the repository
   settings.
6. **Release App and tag protection.** Create the GitHub App
   "Lazurio OpenMausBot Release" (contents write, metadata read), installed
   only on `Lazurio/OpenMausBot`. A tag ruleset "Protect Lazurio channel
   tags" on `refs/tags/v*-lazurio.*` (creation, update, deletion) with that
   App as the only bypass actor. Turn on immutable releases for the
   repository.
7. **Environment.** `lazurio-openmausbot-release`: required reviewers
   `immakermatty` and `lazurio-pablo`,
   `prevent_self_review`, deployments from `main` only, variable
   `LAZURIO_OPENMAUSBOT_RELEASE_CONTROL=reviewed-v1`, variable
   `LAZURIO_RELEASE_APP_ID`, secret `LAZURIO_RELEASE_APP_PRIVATE_KEY`.
8. **First release** `0.1.91-lazurio.1`, dispatched by the Steward. Right after it, cancel the `npm-package.yml` run its tag starts and disable the workflow (Automation boundary). Done on 2026-09-30. `sync-published-release.yml` stays latent; see Automation boundary.

## Testing before a release

1. **CI.** `Lazurio Fork CI` must be green on the pull request and on `main`:
   - the overlay guard (exact upstream tag, no merge commits, only
     allowlisted upstream files changed), upstream workflows disabled, the
     release contract test, `pnpm typecheck` and `pnpm lint`;
   - upstream's own vitest suite in four shards on Linux, split by upstream's
     duration sequencer, without the three tests of the enterprise layer
     (`lazurio/vitest.config.mjs`), plus `pnpm broker:test` and
     `pnpm test:electron`;
   - `Archive`: the release archive built and smoke-tested under
     `<upstream>-lazurio.0`.

   `main`, a manual run (the dispatched check of a rebuild) and a pull
   request that changes upstream code (any upstream file other than Markdown
   and tests), CI, the upstream pin, the test runner, dependencies or shared
   test helpers run the whole vitest suite: upstream's end-to-end tests start
   the server as a child process and load the app through a Vite dev server,
   which vitest's import graph cannot see. Any other pull request (Lazurio
   files, documentation, tests) runs the overlay's own tests and what
   `vitest related` relates to its diff: the changed test files and every
   test that imports a changed file (`scripts/lazurio-ci-scope.mjs`). A test
   that reads a Lazurio file from disk can still miss a pull request and fail
   on `main` after the merge; repair it forward. To see what a pull request
   runs:
   `UPSTREAM_SHA=<pin> node scripts/lazurio-ci-scope.mjs <base> <head>`.
2. **Local archive** (optional, useful when debugging the build). In a clean
   checkout with Node 24+ and pnpm:

   ```bash
   pnpm install --frozen-lockfile
   bash scripts/lazurio-release-archive.sh 0.1.130-lazurio.0 /tmp/omb-release
   ```

   The script stamps the version (and restores `package.json`), builds,
   packs, unpacks into a temporary directory, checks that neither
   `node_modules` nor the enterprise layer is packed, starts `serve` with a
   temporary home, data directory and `OMB_DEFAULT_BOT_CWD`, and checks the
   health endpoint, the reported version, the open-source edition and that
   the first bot starts in that folder.
3. **Canary.** After publishing, move the pins of
   [Ring 0](#ring-0-lazurioexampleorganization) first, open OpenMausBot from
   Launchpad and check the version. Where the Environment has AI, also check
   one bot turn and that the bot works in the Lazurio Folder. Without AI,
   the browser acceptance of Ring 0 below is enough. Only then move other
   Machines.

## Ring 0: LazurioExampleOrganization

Every release goes first to the Environments of LazurioExampleOrganization
(GitHub id 325048785), the reference Organization with fictional data, that
run OpenMausBot, as required by
[decision 0204](https://github.com/Lazurio/LazurioPlatform/blob/main/docs/decision-register.md#0204--lazurioexampleorganization-is-lazurios-reference-organization-with-public-repositories-and-the-first-wave-of-every-rollout).
Since 2026-11-14 the Organization is back in its own tailnet: its
Environments have no public DNS, and people enter them through Tailscale from
an approved device, as in every Organization.

- **No consent or window:** pin moves, restarts, reinstalls and redeploys
  there need neither the consent of the people who use those Environments nor
  a window. The Agent does them as part of the release, on the instruction of
  its Operator, who holds the live Admin role in that Organization, and
  within the Operator's rights. The Agent gains no authority of its own.
- **What stays:** source review, the Machines gates for each pin move, the
  release's approval by the account that didn't dispatch it
  ([Approval](#approval)), no secrets in Git, and every other Organization's
  own consent.
- **The next wave** moves only after browser acceptance on that
  Organization's Environments (decision 0178). A test persona of the
  reference Organization's smoke test opens OpenMausBot (the Environment's
  Automate) in its own browser, from its own approved device over that
  Organization's tailnet, and, once the Organization has AI, a bot team runs
  a harmless task. Automate is a Lazurio sign-in, so the acceptance never
  opens it in the Environment browser
  ([`LAZURIO.md`](../../LAZURIO.md#the-browser-panel), Lazurio accounts go to
  the person's own browser). Because the persona enters through the tailnet
  as a person does, the same acceptance shows that people still reach the
  Environment after the release.

## Dispatching a release

The bot that owns the release dispatches it under the Organization Admin's
account `immakermatty`. Pablo (`lazurio-pablo`) reviews it independently
([Approval](#approval)). The bot may dispatch without waiting for a person
once the pre-release tests have passed: Lazurio Fork CI green on the exact
commit (steps 1 and 2 of [Testing before a release](#testing-before-a-release));
the release workflow then verifies the source and builds and smoke-tests the
archive itself. Ring 0 is the canary after publishing (step 3): it gates the
next wave of Machines, not the release.

1. **Check authorship.** If any pull request authored by
   `lazurio-pablo` landed between the previous release tag and
   `source_sha`, stop before dispatch. Pablo cannot approve his own work
   (Lazurio decision 0169 point 5), and `immakermatty` can't approve a run it
   dispatched. Stop and ask the Organization Admin, who decides how that
   release goes out.
2. **Request.** On an issue of this repository that the release belongs to
   (the rebuild or release issue), post a comment as `immakermatty` that
   starts with `Release dispatch request:` and holds the exact
   `gh workflow run` command with its literal values, for example:

   ```text
   Release dispatch request:
   gh workflow run lazurio-release.yml --repo Lazurio/OpenMausBot --ref main -f version=0.1.130-lazurio.4 -f source_sha=<40-character tip of main> -f upstream_tag=v0.1.130 -f upstream_sha=<40-character upstream tag commit>
   ```

   Pablo compares these exact values with the inputs the run logged,
   so the comment carries the values, not shell variables. Work them out
   with the commands below.
3. **Dispatch** that command unchanged, with the same account, after the
   comment is posted.
4. **Wait** for Pablo's decision ([Approval](#approval)). A rejected
   run is never repeated: fix the cause and dispatch a new release with a new
   request. A run lost to a runner failure may be re-run. Pablo judges
   every attempt again against the same request.

Only from `main`, and only from the commit at its tip:

```bash
VERSION=0.1.130-lazurio.1
SOURCE_SHA="$(git ls-remote https://github.com/Lazurio/OpenMausBot.git refs/heads/main | cut -f1)"
UPSTREAM_TAG=v0.1.130
UPSTREAM_SHA="$(git ls-remote https://github.com/milind-soni/OpenMausBot.git "refs/tags/$UPSTREAM_TAG" | cut -f1)"
# Upstream tags are lightweight: the tag SHA is the commit (the workflow checks it).

gh workflow run lazurio-release.yml --repo Lazurio/OpenMausBot --ref main \
  -f version="$VERSION" \
  -f source_sha="$SOURCE_SHA" \
  -f upstream_tag="$UPSTREAM_TAG" \
  -f upstream_sha="$UPSTREAM_SHA"
gh run list --repo Lazurio/OpenMausBot --workflow lazurio-release.yml --limit 1
```

`Lazurio OpenMausBot Release` then:

1. **Verify source and version** checks the inputs, that `source_sha` is the
   tip of `main`, stands on the exact upstream tag and has no merge commits,
   that no upstream workflow is enabled, that neither tag nor release exists
   and that the version is the highest.
2. **Archive** builds and smoke-tests the archive as CI does.
3. **Publish release** waits for approval in `lazurio-openmausbot-release`.
   After approval it:
   - checks again, before any write, that `source_sha` is still the tip of
     `main`; if `main` moved, it stops and publishes nothing (dispatch again
     from the new tip);
   - writes `SHA256SUMS` and attests the archive;
   - creates the tag `v<version>` on `source_sha` with the release App token
     (the API refuses an existing tag);
   - publishes the GitHub Release as `latest` with the archive,
     `SHA256SUMS` and `release-evidence.json`.

   It never overwrites a tag, release or asset.

## Delegated release approval

This procedure requires separate authorization and verification before
activation. Current mandates remain in force. Approval authority grants
no dispatch rights.

At decision time and before relying on approval, verify current GitHub
Owner membership in the organization that owns this repository. Require
independent evidence of human identity. A GitHub `User` alone is insufficient.
Stop on missing evidence. Appointment cannot validate an earlier decision.
Revocation invalidates unused approval.

Test a single available Owner approving an independent team's release.
Reject self-approval and stale membership. Before activation,
read back the `lazurio-openmausbot-release` environment. Verify the current
human Owners and separately authorized technical accounts. Technical
approval cannot replace an Owner's decision. Allow deployments from
the `main` branch only, `prevent_self_review: true` and
`can_admins_bypass: false`. Require independent technical review of the
same commit separately. GitHub accepts one reviewer, so a passing job
alone cannot prove both decisions.

For each attempt verify the repository, version, source SHA, run ID and
attempt number against trusted records. Identify the requester, original
actor and rerun initiator (`actor` and `triggering_actor`), including
the people represented by agents. One independent Owner may decide.
Nobody may approve their own work or a run they requested, started or
retried, even through another account. An agent may approve only on that
Owner's explicit, traceable instruction for this release. Stop on unknown
identity or changed revision. Recheck every new attempt and retain all
other release checks.

## Approval

When verification and the archive smoke test pass, the run waits in
`lazurio-openmausbot-release`. Keep `immakermatty` and `lazurio-pablo` as
the required reviewers, `prevent_self_review` enabled and deployments
restricted to `main`. The dispatcher cannot approve the release. A PR
approval never counts as a release decision. This applies to
[0.1.130-lazurio.10](https://github.com/Lazurio/OpenMausBot/issues/138) too.

Pablo's [GitHub intake](../lazurio-github-intake.md#deployment-approvals)
uses `OMB_GITHUB_INTAKE_DEPLOYMENTS` with `Lazurio/OpenMausBot` in its
list. It hands each waiting attempt to the reviewer once. If reviewers
change while a run waits, check that **same attempt** as `lazurio-pablo`
before deciding. Set `RUN` to the waiting run id.

```bash
gh api user --jq .login
gh api "repos/Lazurio/OpenMausBot/actions/runs/$RUN/pending_deployments" \
  --jq '.[] | select(.environment.name == "lazurio-openmausbot-release") |
    {id: .environment.id, reviewers: [.reviewers[].reviewer.login], current_user_can_approve}'
```

Proceed only if the signed-in account is
`lazurio-pablo`, it is listed and `current_user_can_approve` is true. That
field reflects the caller. If the handoff is missing or the run still lists
an earlier reviewer, report the blocker on the release issue. Keep the
attempt waiting and preserve the protection rules.

For every attempt Pablo independently checks the following before approval.

1. The pending run is a `workflow_dispatch` of `lazurio-release.yml` by
   `immakermatty` on `main`. Its `head_sha` is still the tip. Review the
   changes since the previous tag and check authorship as in step 1 above.
2. Lazurio Fork CI passed on that exact commit. In this attempt only
   **Publish release** may be waiting for `lazurio-openmausbot-release`.
   Every other job, including **Verify source and version** and
   **Archive / Archive linux-x64**, must have completed successfully.
   If any other job is queued or running, wait and check again.
3. Find the newest issue comment in this repository by `immakermatty`
   created before this run that starts with `Release dispatch request:`.
   Compare the workflow file, ref and all four literal inputs in its command
   against the run and the environment logged by **Verify source and version**.

Reject a mismatched input, stale commit or failed job and identify the
discrepancy. If evidence is missing, the workflow or dispatcher is unknown,
or Pablo authored a PR in the release, leave the attempt waiting. Explain
the blocker on the request issue with the run URL. If there is no request,
comment on the run's head commit instead, include the run URL and mention
`@immakermatty`. Sign the comment with `— Pablo`. Pablo never dispatches,
reruns or cancels a release.

### Recording the decision

For **both approval and rejection**, submit the decision in **Review
deployments** or through the API. Start the deployment comment with
`Run <id> attempt <n>:` so the intake can match it to this attempt.
Include the decision, version, full source SHA, upstream tag and full
upstream SHA checked, the URL of the exact dispatch request comment and
the reason. End with the team signature `— Pablo`.

For the API, use the pending deployment's `ENV_ID`, the current `RUN` and
`ATTEMPT`, and the four values checked in the verification log. Set
`REQUEST_URL` to the dispatch comment's permalink and `ISSUE` to its issue
number. Choose `DECISION=approved` or `DECISION=rejected` explicitly. Set
`REASON` to the checks that passed or the specific difference or failure.

```bash
(
  set -eu
  case "$DECISION" in
    approved|rejected) ;;
    *) echo "Choose approved or rejected" >&2; exit 1 ;;
  esac
  : "${RUN:?}" "${ATTEMPT:?}" "${ENV_ID:?}" "${ISSUE:?}" "${REQUEST_URL:?}"
  : "${VERSION:?}" "${SOURCE_SHA:?}" "${UPSTREAM_TAG:?}" "${UPSTREAM_SHA:?}" "${REASON:?}"
  RUN_URL="https://github.com/Lazurio/OpenMausBot/actions/runs/$RUN"
  EVIDENCE="Run $RUN attempt $ATTEMPT: $DECISION version $VERSION, source $SOURCE_SHA, upstream $UPSTREAM_TAG $UPSTREAM_SHA. Request $REQUEST_URL. $REASON"
  gh api -X POST "repos/Lazurio/OpenMausBot/actions/runs/$RUN/pending_deployments" \
    -F "environment_ids[]=$ENV_ID" -f "state=$DECISION" \
    -f "comment=$EVIDENCE — Pablo"
  printf '%s\n%s\n\n— Pablo\n' "$EVIDENCE" "$RUN_URL" |
    gh issue comment "$ISSUE" --repo Lazurio/OpenMausBot --body-file -
)
```

After GitHub records either decision, also post a **separate signed
decision comment on the request issue** with the run URL and the same
evidence. The example does both. If only the issue comment fails, verify
the recorded decision and retry just the comment. After publication,
verify the archive and complete [Ring 0](#ring-0-lazurioexampleorganization)
before any further rollout.

## Verifying a published release

Use the exact published version under review in place of the example below.
Compare the source commit, upstream base, archive name, SHA-256 and size with
the expected release. Before installation, check the [pin](#how-machines-consume-a-release)
against that evidence.

```bash
VERSION=0.1.130-lazurio.1
mkdir -p "/tmp/omb-$VERSION" && cd "/tmp/omb-$VERSION"
gh release download "v$VERSION" --repo Lazurio/OpenMausBot
sha256sum --check SHA256SUMS            # macOS: shasum -a 256 --check SHA256SUMS
gh attestation verify "openmausbot-$VERSION-linux-x64.tar.gz" --repo Lazurio/OpenMausBot
jq '.source, .artifact.archive' release-evidence.json
```

## No rollback: repair forward

Lazurio has no rollback
([decision 0166](https://github.com/Lazurio/LazurioPlatform/blob/main/docs/decision-register.md#0166--no-rollback-recovery-mode-repairs-forward)).
Fix or revert the commit on `main`, release the next, higher
`-lazurio.N` and move the Machine pins. A Machine that is broken meanwhile
goes to Recovery: an agent repairs it forward, or an issue records
everything needed for the fix. Do not pin a Machine back to an older
release; OpenMausBot migrates its data directory forward, and an older build
is not guaranteed to read what a newer one wrote.

## Do not

- Delete or rewrite a published release, its assets or its tag. A wrong
  release is replaced by a higher version.
- Publish by hand (`gh release create`). Only the workflow fills the channel;
  the tag ruleset keeps `v*-lazurio.*` for the release App.
- Use the release App outside the workflow or copy its private key.
- Force-push `main` outside "Rebuilding on a new upstream tag" and the
  one-time setup.
- Enable or run upstream workflows.

## Automation boundary

Upstream workflow files stay in the tree unchanged, so a rebuild on a new tag
brings no workflow diff, but they are **disabled** in this repository's
Actions settings. They publish to npm (`npm-package.yml`), GHCR
(`docker.yml`), mirror releases (`sync-published-release.yml`), cut
upstream releases (`release.yml`, `prepare-release.yml`) and run upstream's
CI. Enabled here, a push to `main` or a `v*` tag would publish under the
`Lazurio` organization or fail on missing upstream secrets. `Lazurio Fork
CI` and the release both fail while any of them is enabled. When a rebuild
brings a new upstream workflow, disable it too:

```bash
gh workflow list --repo Lazurio/OpenMausBot --all --json id,path,state \
  | jq -r '.[] | select(.path | test("lazurio-") | not) | select(.state == "active") | .id' \
  | xargs -n1 gh workflow disable --repo Lazurio/OpenMausBot
```

Only `lazurio-fork-ci.yml` (read-only; required check), `lazurio-archive.yml`
(called by both others) and the manually dispatched `lazurio-release.yml`
stay active.

GitHub registers a workflow only at its first triggering event, and only a
registered workflow can be disabled. After the one-time bootstrap (2026-09-30)
`docker.yml` and `ci-stop-closed.yml` registered and are disabled. `docker.yml`
fired on the bootstrap push and ended in `startup_failure`, because Actions
allow only GitHub-owned actions plus `pnpm/action-setup`.

Two publishers are still unregistered, and neither can publish from this fork:
npm does not trust this repository for `openmausbot`, and the mirror needs
`RELEASES_PAT`, which the fork does not have.

- `npm-package.yml` (tag `v*`) registers with the first release. The release
  App creates the tag, and App-created tags start workflows, so its first run
  starts on that tag. Right after the first release, cancel that run and run
  the disable command above. On `0.1.91-lazurio.1` (2026-09-30) the run had
  already built and saved its npm tarball as an Actions artifact when the
  cancellation took effect; its `publish to npm` and `update GitHub release`
  jobs were cancelled before they started, so nothing reached npm and the
  release kept its assets. The workflow is now disabled; later releases do
  not start it.
- `sync-published-release.yml` (release published) does **not** register with
  our releases. The release workflow publishes with `GITHUB_TOKEN`, and
  GitHub starts no workflow for events that token causes. It stays latent until
  a release is published another way, for example by hand in the UI or with a
  personal token. After any such publication, run the disable command at once.
  Once registered, the release workflow's pre-tag check refuses it while it is
  enabled.

A rebuild is a triggering event too, because it changes upstream files that
upstream's path filters watch. Its pull request is conflicting and triggers
nothing, but replacing `main` does. The rebuild to `v0.1.95` registered
`docs.yml` and `release.yml` (both disabled since). The rebuilds to `v0.1.115`
and `v0.1.130` bring no new upstream workflow file. The rebuild to `v0.1.130`
changes `ci.yml`, `docker.yml`, `npm-package.yml`, `package-win.yml`,
`prepare-release.yml` and `release.yml`; replacing `main` can start any of them
that is not yet disabled, and any upstream workflow the push registers is
disabled the same way.

GitHub cannot disable a workflow before it registers. Right after the push,
cancel whichever run is still going and run the disable command above;
until then `Lazurio Fork CI` on `main` and the release refuse to proceed.

After the first release, check that only the three `lazurio-*` workflows are
active. Also check that `sync-published-release.yml` is either absent from the
list or disabled. Issue #6 stays open until it is registered and disabled, or
the upstream publish jobs get a reviewed repository guard.
