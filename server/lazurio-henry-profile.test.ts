import { describe, expect, it } from "vitest";

// @ts-expect-error a plain script the release ships as it is
import * as henry from "../lazurio/teams/henry-profile.mjs";

type Rec = Record<string, any>;
const profile: Rec = henry.loadProfile();
const old = { brief: "Old shared rules", leader: "Old lead", worker: "Old work" };
profile.releases = { "0.9.0": { brief: henry.hash(old.brief), leader: henry.hash(old.leader), worker: henry.hash(old.worker) }, ...profile.releases };

const bot = (id: string, name: string, extra: Rec = {}): Rec => ({
  id, name, section: "Steward", soul: name === "Henry" ? old.leader : old.worker, modelSelection: { instanceId: "codex", model: "gpt-6.1-sol", effort: "high" }, ...extra,
});
const packaged = (id: string, agentKey: string) => ({ installedPackage: { id, release: "0.9.0", agentKey } });
const fleet = (): Rec[] => [
  bot("l", "Henry", { chiefOfStaff: true, ...packaged("lazurio-steward", "leader") }),
  bot("w1", "Steward 1", packaged("lazurio-steward", "steward-1")),
  bot("w2", "Renamed", packaged("lazurio-steward", "steward-2")),
  bot("x", "Notes"),
  bot("y", "Steward 9", { section: "Elsewhere" }),
];
const plan = (brief = old.brief, options: Rec = {}, bots = fleet()): Rec => henry.buildPlan(profile, henry.findTeam(bots, "l"), brief, options);

describe("the Henry profile", () => {
  it("lists the shipped texts under the shipped release, so a changed text needs a new release number", () => {
    const listed = henry.loadProfile().releases[profile.release];
    expect(listed).toEqual({ brief: henry.hash(profile.text.brief), leader: henry.hash(profile.text.leader), worker: henry.hash(profile.text.worker) });
  });

  it("finds the leader through the intake and leaves other bots alone", () => {
    const team = henry.findTeam(fleet(), "l");
    expect(team.workers.map((worker: Rec) => worker.id)).toEqual(["w1", "w2"]);
    expect(team.others.map((other: Rec) => other.id)).toEqual(["x"]);
    expect(henry.findTeam(fleet(), undefined).leader.id).toBe("l");
    expect(() => henry.findTeam([bot("x", "Notes")], undefined)).toThrow("no Steward team");
  });

  it("updates an older release and then has nothing to do", () => {
    const first = plan();
    expect(first.stops).toEqual([]);
    expect(first.parts.map((part: Rec) => [part.found, part.changed])).toEqual(Array(4).fill(["0.9.0", true]));
    const updated = fleet().map((entry) => ({ ...entry, soul: entry.id === "l" ? profile.text.leader : profile.text.worker }));
    expect(plan(profile.text.brief, {}, updated)).toMatchObject({ changes: false, stops: [] });
  });

  it("stops at instructions somebody edited here", () => {
    const edited = fleet();
    edited[1]!.soul = "Mine";
    expect(plan("Our own rules").stops).toEqual([expect.stringContaining('team "Steward": brief was edited here')]);
    expect(plan(old.brief, {}, edited).stops).toEqual([expect.stringContaining("Steward 1: soul was edited here")]);
    expect(plan("Our own rules", { replace: true }, edited).stops).toEqual([]);
  });

  it("keeps local additions on every later run", () => {
    const first = plan("Our own rules", { local: "Reviews only client repositories.\n" });
    expect(first.stops).toEqual([]);
    const live = first.parts[0].wanted;
    expect(live).toBe(`${profile.text.brief.trimEnd()}\n\n${henry.LOCAL_MARK}\n\nReviews only client repositories.`);
    expect(plan(live).parts[0]).toMatchObject({ found: profile.release, local: true, changed: false, blocked: false });
    expect(plan(henry.joinLocal(old.brief, "Reviews only client repositories.")).parts[0].wanted).toBe(live);
    expect(plan(live, { local: "" }).parts[0].wanted).toBe(profile.text.brief.trimEnd());
  });

  it("refuses a variant with its own installer and a text over MausBot's limit", () => {
    const variant = fleet();
    variant[0]!.installedPackage.id = "lazurio-steward-other";
    expect(plan(old.brief, {}, variant).stops).toEqual([expect.stringContaining("variant lazurio-steward-other")]);
    expect(plan(old.brief, { local: "x".repeat(24_000) }).stops).toEqual([expect.stringContaining("MausBot takes 24000")]);
  });

  it("reports a model other than the recommended one and never sends it", () => {
    expect(plan().models.map((entry: Rec) => entry.recommended)).toEqual([false, false, false]);
    expect(JSON.stringify(henry.writeRequest(henry.findTeam(fleet(), "l"), plan()))).not.toMatch(/modelSelection|gpt-/);
  });

  it("sends and undoes only the texts that differ", () => {
    const bots = fleet();
    bots[1]!.soul = profile.text.worker;
    const team = henry.findTeam(bots, "l");
    const current = plan(profile.text.brief, {}, bots);
    expect(henry.writeRequest(team, current)).toEqual({ section: "Steward", souls: [
      { botId: "l", from: old.leader, to: profile.text.leader.trimEnd() }, { botId: "w2", from: old.worker, to: profile.text.worker.trimEnd() }] });
    expect(henry.undoFile(team, current)).toEqual({ version: 1, bots: [
      { name: "Henry", team: "Steward", soul: old.leader }, { name: "Renamed", team: "Steward", soul: old.worker }] });
    expect(henry.undoCommand("/b/before.team.json", "4999")).toBe("openmausbot team apply /b/before.team.json --port 4999");
  });

  it("waits only for running work and stops safely at any other refusal", async () => {
    const busy = { status: 409, body: { reason: "busy", error: "working: Henry" } };
    const run = async (answers: Rec[], patience = 5) => {
      let pauses = 0;
      await henry.send(async () => answers.shift(), { pause: async () => { pauses += 1; }, expired: () => pauses >= patience });
      return pauses;
    };
    expect(await run([busy, busy, { status: 200 }])).toBe(2);
    await expect(run([busy, busy, busy], 2)).rejects.toMatchObject({ code: 3, message: expect.stringContaining("did not finish in time, nothing was changed") });
    await expect(run([{ status: 409, body: { reason: "edited", error: "edited meanwhile: Henry" } }])).rejects.toMatchObject({ code: 3, message: expect.stringContaining("edited meanwhile") });
    await expect(run([{ status: 404 }])).rejects.toMatchObject({ code: 3, message: expect.stringContaining("Lazurio Machines updates it first") });
    await expect(run([{ status: 500 }])).rejects.toMatchObject({ code: 1 });
  });

  it("orders Lazurio versions by number", () => {
    expect(henry.compareVersions("0.1.130-lazurio.9", "0.1.130-lazurio.11")).toBeLessThan(0);
    expect(henry.compareVersions("0.1.131-lazurio.1", "0.1.130-lazurio.11")).toBeGreaterThan(0);
  });
});
