import { afterEach, expect, it, vi } from "vitest";
import { DATA_DIR } from "./config.ts";
import { acquireDataDirLease } from "./data-dir-lease.ts";
import { closeMessageDb } from "./message-db.ts";
import { handedStateUsable, unseenMessages } from "./delta-context.ts";
import { Store, toWireTask } from "./store.ts";
import type { CodexContinuation } from "./lazurio-codex-continuation.ts";

const selection = () => ({ instanceId: "codex", model: "gpt-5.4" });

let release: (() => boolean) | undefined;
afterEach(() => { release?.(); release = undefined; });

function fixture() {
  const lease = acquireDataDirLease(DATA_DIR);
  release = () => lease.release();
  const store = new Store(selection, undefined, instance => instance === "codex" ? "codex" : undefined);
  const bot = store.createBot({}, { seedMessages: false });
  const id = bot.threadId;
  const question = store.appendMessage(id, { role: "user", kind: "text", text: "Question" });
  const answer = store.appendMessage(id, { role: "bot", kind: "text", text: "Answer" });
  const source = {
    id: "original-" + id, modelProvider: "custom", forkedFromId: null, cwd: "/example", ephemeral: false,
    status: { type: "notLoaded" },
    turns: [{ id: "one", status: "completed", itemsView: "full", items: [
      { type: "userMessage", text: question.text }, { type: "agentMessage", text: answer.text },
    ] }],
  };
  const fork = { ...structuredClone(source), id: "child-" + id, forkedFromId: source.id, modelProvider: "openai" };
  store.setResumeCursor(bot.id, "codex", source.id, id);
  store.markTaskDispatched(bot.id, id, "codex");
  store.setHandedMessages(bot.id, id, "codex", { session: source.id, ids: [], through: answer.id });
  const task = store.taskByThread(bot.id, id)!;
  const adopt = () => store.adoptCodexFork(lease, bot.id, id, { source, fork });
  return { store, bot, id, source, fork, task, adopt, order: [question.id, answer.id] };
}

it("preserves the same thread, visible history and delivery position across reload, once", () => {
  const { store, bot, id, task, adopt, fork, order } = fixture();
  const before = toWireTask(task, bot.modelSelection);
  expect(adopt()).toBe(true);
  expect(adopt()).toBe(false);
  expect(toWireTask(task, bot.modelSelection)).toEqual(before);
  expect(store.bot(bot.id)?.resumeCursors.codex).toBe(fork.id);
  closeMessageDb();
  const reopened = new Store(selection);
  expect(reopened.bot(bot.id)?.threadId).toBe(id);
  expect(reopened.bot(bot.id)?.resumeCursors.codex).toBe(fork.id);
  const restored = reopened.taskByThread(bot.id, id)!;
  expect(restored.resumeCursors.codex).toBe(fork.id);
  const delivery = restored.handedMessages!.codex;
  expect(handedStateUsable(delivery, fork.id, order)).toBe(true);
  const next = reopened.appendMessage(id, { role: "user", kind: "text", text: "Continue" });
  const rows = reopened.activePath(id);
  expect(rows.map(row => row.text)).toEqual(["Question", "Answer", "Continue"]);
  expect(unseenMessages(rows.map(row => ({
    id: row.id, role: row.role === "user" ? "user" : "assistant", text: row.text!,
  })), [...order, next.id], delivery).map(row => row.id)).toEqual([next.id]);
});

it("leaves a different active conversation alone", () => {
  const { store, bot, task, adopt, fork } = fixture();
  const other = store.createTask(bot.id)!;
  store.setResumeCursor(bot.id, "codex", "other", other.threadId);
  expect(adopt()).toBe(true);
  expect(task.resumeCursors.codex).toBe(fork.id);
  expect(bot.threadId).toBe(other.threadId);
  expect(bot.resumeCursors.codex).toBe("other");
});

it.each([
  { id: "" }, { forkedFromId: "wrong" }, { modelProvider: "other" }, { cwd: "/different" },
  { status: { type: "active" } }, { ephemeral: true }, { turns: [] },
] satisfies Partial<CodexContinuation["fork"]>[])("rejects mismatched evidence %j", patch => {
  const { task, fork, adopt, source } = fixture();
  Object.assign(fork, patch);
  expect(adopt()).toBe(false);
  expect(task.resumeCursors.codex).toBe(source.id);
  expect(task.handedMessages?.codex.session).toBe(source.id);
});

it("rejects modified and partial turns, stale delivery state, busy tasks and conflicting bindings", () => {
  const { store, bot, task, fork, source, adopt } = fixture();
  fork.turns[0].items[1].text = "Changed";
  expect(adopt()).toBe(false);
  fork.turns = structuredClone(source.turns);
  fork.turns[0].itemsView = source.turns[0].itemsView = "summary";
  expect(adopt()).toBe(false);
  fork.turns[0].itemsView = source.turns[0].itemsView = "full";
  task.handedMessages!.codex.session = "stale";
  expect(adopt()).toBe(false);
  task.handedMessages!.codex.session = source.id;
  task.busy = true;
  expect(adopt()).toBe(false);
  task.busy = false;
  const other = store.createTask(bot.id, "other", false)!;
  store.setResumeCursor(bot.id, "codex", fork.id, other.threadId);
  expect(adopt()).toBe(false);
  expect(bot.resumeCursors.codex).toBe(source.id);
});

it("rolls back both bindings in memory and on disk when saving fails", () => {
  const { store, bot, id, task, source, adopt } = fixture();
  const spy = vi.spyOn(store as unknown as { saveBots(): void }, "saveBots")
    .mockImplementationOnce(() => { throw new Error("disk full"); });
  expect(adopt).toThrow();
  spy.mockRestore();
  expect(task.resumeCursors.codex).toBe(source.id);
  expect(task.handedMessages?.codex.session).toBe(source.id);
  expect(bot.resumeCursors.codex).toBe(source.id);
  closeMessageDb();
  const reopened = new Store(selection).taskByThread(bot.id, id)!;
  expect(reopened.resumeCursors.codex).toBe(source.id);
  expect(reopened.handedMessages?.codex.session).toBe(source.id);
});
