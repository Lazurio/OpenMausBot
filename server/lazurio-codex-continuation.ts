import { isDeepStrictEqual } from "node:util";

interface NativeThread {
  id: string;
  forkedFromId: string | null;
  modelProvider: string;
  cwd: string;
  status: { type: string };
  ephemeral: boolean;
  turns: { id: string; status: string; itemsView: string; items: { type: string }[] }[];
}

/** Full thread/read results obtained locally with includeTurns=true while both writers are stopped. */
export interface CodexContinuation {
  source: NativeThread;
  fork: NativeThread;
}

export function sameCodexHistory({ source, fork }: CodexContinuation): boolean {
  const quiet = (thread: NativeThread) => thread.ephemeral === false &&
    (thread.status.type === "idle" || thread.status.type === "notLoaded");
  return quiet(source) && quiet(fork) && !!source.id.trim() && !!fork.id.trim() &&
    source.id !== fork.id && fork.forkedFromId === source.id &&
    !!source.cwd && source.cwd === fork.cwd && fork.modelProvider === "openai" &&
    source.turns.length > 0 && source.turns.every(turn =>
      !!turn.id && turn.status === "completed" && turn.itemsView === "full" && turn.items.length > 0) &&
    source.turns.some(turn => turn.items.some(item => item.type === "userMessage")) &&
    source.turns.some(turn => turn.items.some(item => item.type === "agentMessage")) &&
    isDeepStrictEqual(source.turns, fork.turns);
}
