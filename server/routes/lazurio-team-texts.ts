// Lazurio overlay: POST /api/lazurio/team-texts replaces a team's shared
// instructions and souls in one step, for lazurio/teams/henry-profile.mjs
// (docs/lazurio-henry-profile.md). Each text names the one it replaces. The
// request is refused, with nothing written, while a bot of the team works or
// when any of those texts is another one by now. Admin-scoped by default.
import { z } from "zod";

import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile.ts";
import { profileSnapshot } from "../profile-revision.ts";
import { recordProfileChange } from "../profile-versions.ts";
import { readSectionContext, SECTION_CONTEXT_MAX_BYTES, writeSectionContext } from "../section-context.ts";
import { sectionKey, type BotRecord, type Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface TeamTextsRouteDeps {
  store: Pick<Store, "bots" | "setSoul">;
  botHasActiveTurn(botId: string): boolean;
  threadBusy(botId: string, threadId: string): boolean;
  changed(bot: BotRecord): void;
}

const change = z.object({ from: z.string(), to: z.string() }).strict();
const bodySchema = z.object({
  section: z.string().trim().min(1),
  brief: change.optional(),
  souls: z.array(change.extend({ botId: z.string() }).strict()).default([]),
}).strict();

export function createTeamTextsRoutes({ store, botHasActiveTurn, threadBusy, changed }: TeamTextsRouteDeps): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/lazurio/team-texts") return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const parsed = bodySchema.safeParse(await readBody(req));
    if (!parsed.success) return json(res, 400, { error: z.prettifyError(parsed.error) });
    const { section, brief, souls } = parsed.data;

    const team = store.bots.filter((bot) => !bot.hidden && sectionKey(bot.section) === sectionKey(section));
    const targets = souls.flatMap((soul) => team.filter((bot) => bot.id === soul.botId).map((bot) => ({ bot, soul })));
    if (!team.length || targets.length !== souls.length) return json(res, 409, { reason: "edited", error: "a bot is no longer in this team" });
    if (brief && Buffer.byteLength(brief.to) > SECTION_CONTEXT_MAX_BYTES) return json(res, 400, { error: `the shared instructions are over ${SECTION_CONTEXT_MAX_BYTES} bytes` });
    if (souls.some((soul) => Buffer.byteLength(soul.to) > BOT_PROFILE_LIMITS.soul)) return json(res, 400, { error: `a soul is over ${BOT_PROFILE_LIMITS.soul} bytes` });

    const working = team.filter((bot) => botHasActiveTurn(bot.id) || (bot.tasks ?? []).some((task) => threadBusy(bot.id, task.threadId)));
    if (working.length) return json(res, 409, { reason: "busy", error: `working: ${working.map((bot) => bot.name).join(", ")}` });
    const edited = [
      ...(brief && (readSectionContext(section)?.text ?? "").trimEnd() !== brief.from.trimEnd() ? ["the shared instructions"] : []),
      ...targets.filter(({ bot, soul }) => (bot.soul ?? "").trimEnd() !== soul.from.trimEnd()).map(({ bot }) => bot.name),
    ];
    if (edited.length) return json(res, 409, { reason: "edited", error: `edited meanwhile: ${edited.join(", ")}` });

    if (brief) writeSectionContext(section, brief.to);
    for (const { bot, soul } of targets) {
      const before = profileSnapshot(bot);
      const updated = store.setSoul(bot.id, soul.to);
      if (!updated) continue;
      recordProfileChange(bot.id, "user", "api", before, profileSnapshot(updated));
      changed(updated);
    }
    return json(res, 200, { written: Number(Boolean(brief)) + targets.length });
  };
}
