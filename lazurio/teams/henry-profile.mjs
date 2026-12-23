#!/usr/bin/env node
// Brings an installed Steward team to the release of steward.openmaus.json beside this file.
// Reads only, unless --apply. docs/lazurio-henry-profile.md
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const HERE = dirname(fileURLToPath(import.meta.url));
const FILES = ["henry-profile.mjs", "henry.profile.json", "steward.openmaus.json"];
export const LOCAL_MARK = "## Local additions (kept by henry-profile; where they differ from the text above, they win)";
const MAX_BYTES = 24_000;
const EXIT = { ok: 0, failed: 1, usage: 2, blocked: 3 };

const USAGE = `henry-profile.mjs [--host SSH_ALIAS] [--apply] [options]

Without --apply it only reads and prints what it would change.
  --host ALIAS   run in that Environment over ssh instead of here
  --apply        back up, change the team's shared instructions and souls, read them back
  --local FILE   this Environment's own text, kept after the shared instructions on every later run
  --replace      overwrite instructions somebody edited here (the backup keeps them)
  --wait MIN     how long to wait for running work to finish (default 30)
  --port PORT    MausBot's port (default 4102)
  --json         print the report as JSON`;

export class Stop extends Error {
  constructor(message, code = EXIT.failed) { super(message); this.code = code; }
}

export const hash = (text) => createHash("sha256").update(text.trimEnd()).digest("hex");

export function splitLocal(text) {
  const at = text.indexOf(LOCAL_MARK);
  return at < 0 ? { base: text.trimEnd(), local: "" } : { base: text.slice(0, at).trimEnd(), local: text.slice(at + LOCAL_MARK.length).trim() };
}

export const joinLocal = (base, local) => (local.trim() ? `${base.trimEnd()}\n\n${LOCAL_MARK}\n\n${local.trim()}` : base.trimEnd());

export function compareVersions(a, b) {
  const [left, right] = [a, b].map((version) => (version.match(/\d+/g) ?? []).map(Number));
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export function loadProfile(dir = HERE) {
  const profile = JSON.parse(readFileSync(join(dir, "henry.profile.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(join(dir, profile.package), "utf8")).package;
  const leader = pkg.agents.find((agent) => agent.key === pkg.team.leader);
  const worker = pkg.agents.find((agent) => agent.key !== pkg.team.leader);
  return { ...profile, id: pkg.id, release: pkg.release, text: { brief: pkg.team.brief, leader: leader.soul, worker: worker.soul } };
}

/** The Steward team of this server: the intake's bot leads it, its workers are the imported or "Steward N" bots beside it. */
export function findTeam(bots, intakeBotId) {
  const visible = bots.filter((bot) => !bot.hidden);
  const packaged = visible.filter((bot) => bot.installedPackage?.id?.startsWith("lazurio-steward") && bot.chiefOfStaff);
  const leader = visible.find((bot) => bot.id === intakeBotId) ?? (packaged.length === 1 ? packaged[0] : undefined);
  if (!leader) throw new Stop("no Steward team here: the GitHub intake names no bot, and there is not exactly one imported Steward leader");
  if (!leader.section) throw new Stop(`"${leader.name}" is in no team, so there are no shared instructions to update`);
  const mates = visible.filter((bot) => bot.id !== leader.id && bot.section === leader.section);
  const isWorker = (bot) => bot.installedPackage?.agentKey?.startsWith("steward-") || /^Steward \d+$/.test(bot.name);
  return { leader, workers: mates.filter(isWorker), others: mates.filter((bot) => !isWorker(bot)) };
}

export function planText(profile, part, live, { local, replace } = {}) {
  const current = splitLocal(live);
  const release = Object.keys(profile.releases).findLast((name) => profile.releases[name][part] === hash(current.base));
  const kept = local ?? current.local;
  const wanted = joinLocal(profile.text[part], kept);
  return {
    found: release ?? (current.base ? "edited here" : "empty"),
    local: Boolean(kept),
    blocked: !release && current.base !== "" && !replace && local === undefined,
    changed: live.trimEnd() !== wanted,
    wanted,
    before: live.trimEnd(),
  };
}

export function buildPlan(profile, team, brief, options = {}) {
  const variant = team.leader.installedPackage?.id;
  const parts = [
    { name: `team "${team.leader.section}"`, kind: "brief", ...planText(profile, "brief", brief, options) },
    ...[team.leader, ...team.workers].map((bot) => ({
      name: bot.name, kind: "soul", bot,
      ...planText(profile, bot === team.leader ? "leader" : "worker", bot.soul ?? "", { replace: options.replace }),
    })),
  ];
  const models = [team.leader, ...team.workers].map((bot) => {
    const { instanceId, model, effort } = bot.modelSelection ?? {};
    return { bot, now: `${instanceId}/${model} ${effort ?? "default"}`,
      recommended: instanceId === profile.model.instanceId && model === profile.model.model && effort === profile.model.effort };
  });
  const stops = [];
  if (variant && variant !== profile.id) stops.push(`this team is the variant ${variant}, which has its own installer`);
  if (!team.workers.length) stops.push(`team "${team.leader.section}" has no Steward workers`);
  for (const part of parts) {
    if (part.blocked) stops.push(`${part.name}: ${part.kind} was edited here; ${part.kind === "brief" ? "keep that text with --local FILE, or " : ""}overwrite it with --replace`);
    if (Buffer.byteLength(part.wanted) > MAX_BYTES) stops.push(`${part.name}: ${part.kind} would have ${Buffer.byteLength(part.wanted)} bytes, MausBot takes ${MAX_BYTES}; shorten the local additions`);
  }
  const changes = parts.some((part) => part.changed);
  return { parts, models, stops, changes };
}

/** The request that replaces every differing text at once; the server checks each `from` as it writes. */
export function writeRequest(team, plan) {
  const [brief, ...souls] = plan.parts;
  return {
    section: team.leader.section,
    ...(brief.changed ? { brief: { from: brief.before, to: brief.wanted } } : {}),
    souls: souls.filter((part) => part.changed).map((part) => ({ botId: part.bot.id, from: part.before, to: part.wanted })),
  };
}

/** The team file that takes the request back. It names only the texts the request replaces. */
export function undoFile(team, plan) {
  const [brief, ...souls] = plan.parts;
  return {
    version: 1,
    ...(brief.changed ? { teams: [{ name: team.leader.section, brief: brief.before }] } : {}),
    bots: souls.filter((part) => part.changed).map((part) => ({ name: part.bot.name, team: team.leader.section, soul: part.before })),
  };
}

export const undoCommand = (file, port) => `openmausbot team apply ${file} --port ${port}`;

/** Sends the request until the team is idle. Any other refusal means that nothing was written. */
export async function send(post, { pause, expired }) {
  for (;;) {
    const { status, body } = await post();
    if (status === 200) return;
    if (status === 404) throw new Stop("this MausBot cannot replace the texts safely, so nothing was changed; Lazurio Machines updates it first", EXIT.blocked);
    if (status >= 500) throw new Stop(`MausBot failed while writing: ${body?.error ?? `HTTP ${status}`}`);
    if (status !== 409 || body?.reason !== "busy") throw new Stop(`MausBot refused, nothing was changed: ${body?.error ?? `HTTP ${status}`}`, EXIT.blocked);
    if (expired()) throw new Stop(`the team did not finish in time, nothing was changed: ${body.error}`, EXIT.blocked);
    await pause();
  }
}

function runRemote(host, args, local) {
  if (!/^[A-Za-z0-9][\w.@-]*$/.test(host)) throw new Stop(`--host is not an ssh alias: ${host}`, EXIT.usage);
  const stage = mkdtempSync(join(tmpdir(), "henry-profile-"));
  try {
    for (const name of FILES) copyFileSync(join(HERE, name), join(stage, name));
    if (local) copyFileSync(local, join(stage, "local.md"));
    const bundle = execFileSync("tar", ["-cf", "-", "-C", stage, "."]);
    const remote = `d=$(mktemp -d) && tar -xf - -C "$d" && PATH="$HOME/.local/bin:$PATH" node "$d/henry-profile.mjs" ${[...args, ...(local ? ['--local "$d/local.md"'] : [])].join(" ")}; s=$?; rm -rf "$d"; exit $s`;
    const done = spawnSync("ssh", ["-o", "BatchMode=yes", host, remote], { input: bundle, stdio: ["pipe", "inherit", "inherit"] });
    if (done.status === null || done.status === 255) throw new Stop(`ssh ${host} failed; nothing is known about that Environment`);
    return done.status;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function readEnvironment(profile, root) {
  const version = root ? JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version : undefined;
  const skillFile = join(homedir(), "Lazurio/.agents/skills", profile.skill, "SKILL.md");
  const skill = existsSync(skillFile) ? readFileSync(skillFile, "utf8").match(/base-instructions-\d+/)?.[0] ?? "present, no version" : "missing";
  const unit = spawnSync("systemctl", ["--user", "show", "mausbot", "-p", "Environment", "--value"], { encoding: "utf8" });
  const set = Object.fromEntries((unit.stdout ?? "").split(/\s+/).filter((entry) => entry.startsWith("OMB_GITHUB_INTAKE")).map((entry) => entry.split("=")));
  const intakeDiffers = Object.entries(profile.intake).filter(([name, value]) => set[name] !== undefined && set[name] !== value).map(([name, value]) => `${name}=${set[name]}, profile ${value}`);
  return { version, skill, intakeDiffers };
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: { host: { type: "string" }, apply: { type: "boolean" }, local: { type: "string" }, replace: { type: "boolean" },
      wait: { type: "string", default: "30" }, port: { type: "string", default: "4102" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } }));
  } catch (error) { throw new Stop(`${error.message}\n\n${USAGE}`, EXIT.usage); }
  if (values.help) { console.log(USAGE); return EXIT.ok; }
  for (const name of ["wait", "port"]) if (!/^\d+$/.test(values[name])) throw new Stop(`--${name} is a number`, EXIT.usage);
  if (values.local && !existsSync(values.local)) throw new Stop(`no file ${values.local}`, EXIT.usage);
  if (values.host) {
    const args = [...["apply", "replace", "json"].filter((name) => values[name]).map((name) => `--${name}`), "--wait", values.wait, "--port", values.port];
    return runRemote(values.host, args, values.local);
  }

  const profile = loadProfile();
  const base = `http://127.0.0.1:${values.port}`;
  const request = (path, init) => fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(20_000) }).catch((error) => { throw new Stop(`MausBot does not answer at ${base}: ${error.cause?.code ?? error.message}`); });
  const api = async (path) => {
    const response = await request(path);
    if (!response.ok) throw new Stop(`${path}: HTTP ${response.status}`);
    return response.json();
  };
  const root = join(homedir(), ".local/share/lazurio/mausbot/current");
  const options = { replace: values.replace, ...(values.local ? { local: readFileSync(values.local, "utf8") } : {}) };
  const look = async () => {
    const [intake, fleet] = [await api("/api/github-intake"), await api("/api/bots?messages=0")];
    const team = findTeam(fleet.bots, intake.bot?.id);
    const brief = String((await api(`/api/section-context?section=${encodeURIComponent(team.leader.section)}`)).text ?? "");
    return { intake, team, brief };
  };

  const { intake, team, brief } = await look();
  const plan = buildPlan(profile, team, brief, options);
  const environment = readEnvironment(profile, existsSync(join(root, "package.json")) ? root : undefined);
  const report = {
    profile: profile.release,
    state: plan.stops.length ? "blocked" : plan.changes ? "outdated" : "current",
    team: team.leader.section,
    package: team.leader.installedPackage ? `${team.leader.installedPackage.id} ${team.leader.installedPackage.release} at import` : "not imported from a package",
    texts: plan.parts.map(({ name, kind, found, local, changed }) => ({ name, kind, found, local, changed })),
    models: plan.models.map((entry) => ({ name: entry.bot.name, now: entry.now, recommended: entry.recommended })),
    leftAlone: team.others.map((bot) => bot.name),
    mausbot: { version: environment.version ?? "unknown", minimum: profile.minimumMausbot, ok: environment.version ? compareVersions(environment.version, profile.minimumMausbot) >= 0 : null },
    skill: environment.skill,
    intake: { enabled: intake.enabled, state: intake.state, needsRecovery: intake.needsRecovery, differs: environment.intakeDiffers },
    stops: plan.stops,
  };

  if (values.apply && !plan.stops.length && plan.changes) {
    const deadline = Date.now() + Number(values.wait) * 60_000;
    const backup = join(homedir(), "Backups/henry-profile", new Date().toISOString().replace(/[-:]|\.\d+/g, ""));
    const before = join(backup, "before.team.json");
    const undo = undoCommand(before, values.port);
    mkdirSync(backup, { recursive: true, mode: 0o700 });
    writeFileSync(before, JSON.stringify(undoFile(team, plan), null, 2), { mode: 0o600 });
    const body = JSON.stringify(writeRequest(team, plan));
    const post = async () => {
      const response = await request("/api/lazurio/team-texts", { method: "POST", headers: { "content-type": "application/json" }, body });
      return { status: response.status, body: await response.json().catch(() => undefined) };
    };
    try {
      await send(post, { pause: () => new Promise((resolve) => setTimeout(resolve, 5_000)), expired: () => Date.now() >= deadline });
      const after = await look();
      const check = buildPlan(profile, after.team, after.brief);
      const pick = (bots) => JSON.stringify(bots.map((bot) => [bot.id, bot.mainThreadId, bot.modelSelection]).sort());
      if (check.changes || check.stops.length) throw new Stop("the server does not hold the profile after the change");
      if (pick([team.leader, ...team.workers]) !== pick([after.team.leader, ...after.team.workers])) throw new Stop("a bot, its main conversation or its model is not the one from before");
    } catch (error) { throw error.code === EXIT.blocked ? error : new Stop(`${error.message}\nThe earlier texts: ${undo}`); }
    report.state = "applied";
    report.backup = before;
    report.undo = undo;
  }

  if (values.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`Henry profile ${report.profile}: ${report.state} (team "${report.team}", ${report.package})`);
    for (const text of report.texts) console.log(`  ${text.name} ${text.kind}: ${report.state === "applied" ? `${text.found} → ${report.profile}` : text.found}${text.local ? " + local additions" : ""}`);
    for (const model of report.models) console.log(`  ${model.name} model: ${model.now}${model.recommended ? "" : ` (recommended ${profile.model.instanceId}/${profile.model.model} ${profile.model.effort})`}`);
    if (report.leftAlone.length) console.log(`  left alone: ${report.leftAlone.join(", ")}`);
    console.log(`  MausBot ${report.mausbot.version}${report.mausbot.ok === false ? `: older than ${report.mausbot.minimum}; Lazurio Machines updates it` : ""}`);
    console.log(`  skill ${profile.skill}: ${report.skill}`);
    console.log(`  GitHub intake: ${report.intake.enabled ? `${report.intake.state}, ${report.intake.needsRecovery ?? 0} need recovery` : "off"}${report.intake.differs.length ? `; ${report.intake.differs.join("; ")}` : ""}`);
    for (const stop of report.stops) console.log(`  STOP ${stop}`);
    if (report.state === "outdated") console.log("Nothing was changed. Add --apply to deploy.");
    if (report.undo) console.log(`Read back: every text matches. To go back: ${report.undo}`);
  }
  return report.stops.length ? EXIT.blocked : EXIT.ok;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }, (error) => {
    console.error(error instanceof Stop ? `STOP: ${error.message}` : error);
    process.exitCode = error instanceof Stop ? error.code : EXIT.failed;
  });
}
