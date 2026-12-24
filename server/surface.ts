// Lazurio overlay: a bot works on this host through its shell and files, and on web pages in the Environment
// browser from its own agent-browser session. MausBot's own computers, its control of this host's screen and
// its own browser are removed, so a turn has no place to choose and no screen tools.
import type { Surface } from "../shared/wire.ts";
export type { Surface };

export const SURFACE_PROMPT =
  " OpenMausBot mounts no tools of its own for this computer's screen. Work with programs on the screen only through the Environment's `computer` tools, when your tool list has them; without them say that you cannot, and never claim to have opened or checked such a program. Web pages and running web apps need no screen tools: work with them in the Environment browser whenever these instructions give you one.";
