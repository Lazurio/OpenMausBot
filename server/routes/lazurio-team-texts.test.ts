import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Rec = Record<string, any>;

describe("replacing a team's texts in one step", () => {
  let dir: string;
  let bots: Rec[];
  let working: Set<string>;
  let context: typeof import("../section-context.ts");
  let call: (body: unknown, beforeCheck?: () => void) => Promise<{ status: number; body: Rec }>;
  const changed = vi.fn();

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "omb-team-texts-"));
    vi.stubEnv("OMB_DATA_DIR", dir);
    vi.resetModules();
    changed.mockClear();
    working = new Set();
    bots = [
      { id: "l", name: "Henry", section: "Steward", soul: "lead 1" },
      { id: "w", name: "Steward 1", section: "Steward", soul: "work 1", tasks: [{ threadId: "t1" }] },
      { id: "x", name: "Elsewhere", section: "Other", soul: "other" },
    ];
    context = await import("../section-context.ts");
    context.writeSectionContext("Steward", "rules 1");
    const { createTeamTextsRoutes } = await import("./lazurio-team-texts.ts");
    const handler = createTeamTextsRoutes({
      store: { bots, setSoul: (id: string, soul: string) => { const bot = bots.find((entry) => entry.id === id)!; bot.soul = soul; return bot; } } as never,
      botHasActiveTurn: (id) => working.has(id),
      threadBusy: (_id, threadId) => working.has(threadId),
      changed,
    });
    call = async (body, beforeCheck) => {
      const answer = { status: 0, body: {} as Rec };
      await handler({ path: "/api/lazurio/team-texts", method: "POST", req: {}, res: {}, readBody: async () => { beforeCheck?.(); return body; },
        json: (_res: unknown, status: number, value: Rec) => { answer.status = status; answer.body = value; } } as never);
      return answer;
    };
  });
  afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

  const request = () => ({ section: "Steward", brief: { from: "rules 1", to: "rules 2" }, souls: [{ botId: "l", from: "lead 1", to: "lead 2" }, { botId: "w", from: "work 1", to: "work 2" }] });
  const texts = () => [context.readSectionContext("Steward")?.text, ...bots.map((bot) => bot.soul)];
  const untouched = ["rules 1", "lead 1", "work 1", "other"];

  it("replaces them all", async () => {
    expect(await call(request())).toEqual({ status: 200, body: { written: 3 } });
    expect(texts()).toEqual(["rules 2", "lead 2", "work 2", "other"]);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a soul", () => { bots[1]!.soul = "mine"; }, "Steward 1"],
    ["the shared instructions", () => { context.writeSectionContext("Steward", "ours"); }, "the shared instructions"],
  ])("writes nothing when %s was edited just before the check", async (_what, edit, named) => {
    const answer = await call(request(), edit);
    expect(answer).toMatchObject({ status: 409, body: { reason: "edited", error: expect.stringContaining(named) } });
    expect(texts()).not.toContain("lead 2");
    expect(texts()).not.toContain("rules 2");
    expect(texts().some((text) => text === "mine" || text === "ours")).toBe(true);
  });

  it.each(["l", "t1"])("writes nothing while the team works (%s)", async (busy) => {
    expect(await call(request(), () => { working.add(busy); })).toMatchObject({ status: 409, body: { reason: "busy" } });
    expect(texts()).toEqual(untouched);
  });

  it("does not wait for another team and refuses its bots", async () => {
    working.add("x");
    expect((await call({ section: "Steward", souls: [{ botId: "x", from: "other", to: "taken" }] })).status).toBe(409);
    expect(texts()).toEqual(untouched);
    expect((await call(request())).status).toBe(200);
  });

  it("writes nothing when one text is over the limit or the body is not the contract's", async () => {
    const long = request();
    long.souls[1]!.to = "x".repeat(24_001);
    expect((await call(long)).status).toBe(400);
    expect((await call({ ...request(), force: true })).status).toBe(400);
    expect(texts()).toEqual(untouched);
  });
});
