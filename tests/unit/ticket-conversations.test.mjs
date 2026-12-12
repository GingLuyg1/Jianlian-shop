import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import vm from "node:vm";

const api = {};
const source = readFileSync("lib/tickets/types.ts", "utf8");
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: api });

const message = (id, sender, createdAt) => ({ id, sender, createdAt });
const ticket = (id, userId, messages = []) => ({ id, userId, messages, email: "same@example.org", createdAt: id });

test("verified owners share a timeline with original reply targets, unrelated and legacy users stay isolated", () => {
  const a = ticket("t1", "a", [message("m2", "support", "02")]);
  const b = ticket("t2", "a", [message("m1", "user", "01")]);
  b.channel = "live_chat";
  const groups = api.groupConversations([a, b, ticket("t3","b"), ticket("t4"), ticket("t5")]);
  assert.equal(groups.size, 4);
  const list = api.conversationMessages(groups.get(api.conversationKey(a)));
  assert.equal(list[0].ticket, b);
  assert.equal(list[1].ticket, a);
});

test("receipt is idempotent, excludes own or recalled messages, and retains unseen replies", () => {
  const item = ticket("t1", "a", [message("1","support"), message("2","support"),
    message("3","user"), { ...message("4","support"), recalled:true }, message("msg-ack-a","support")]);
  item.hasUnreadReply = true;
  const seen = new Set(["1","3","4","msg-ack-a"]);
  const partial = api.applyTicketReceipts(item, seen, "user", "first");
  assert.equal(partial.hasUnreadReply, true);
  assert.equal(partial.messages[0].readAt, "first");
  assert.ok(partial.messages.slice(1).every(m => !m.readAt));
  assert.equal(api.applyTicketReceipts(partial, seen, "user", "again"), partial);
  const all = api.applyTicketReceipts(partial, new Set(["2"]), "user", "second");
  assert.equal(all.hasUnreadReply, false);
  assert.equal(api.applyTicketReceipts(all, seen, "support", "third").messages[2].readAt, "third");
});
