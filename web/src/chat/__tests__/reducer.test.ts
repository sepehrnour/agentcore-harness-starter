import { describe, expect, it } from "vitest";
import { chatReducer, initialChatState } from "../reducer";

describe("chatReducer", () => {
  it("user_message appends user msg and opens an empty assistant msg", () => {
    const s = chatReducer(initialChatState, { type: "user_message", text: "hi" });
    expect(s.messages).toHaveLength(2);
    expect(s.messages[0]).toMatchObject({ role: "user", text: "hi" });
    expect(s.messages[1]).toMatchObject({ role: "assistant", text: "" });
    expect(s.streaming).toBe(true);
  });

  it("delta appends to the last assistant message", () => {
    let s = chatReducer(initialChatState, { type: "user_message", text: "hi" });
    s = chatReducer(s, { type: "delta", text: "he" });
    s = chatReducer(s, { type: "delta", text: "llo" });
    expect(s.messages[1].text).toBe("hello");
  });

  it("tool_use records the tool on the assistant message", () => {
    let s = chatReducer(initialChatState, { type: "user_message", text: "time?" });
    s = chatReducer(s, { type: "tool_use", name: "current_time" });
    expect(s.messages[1].toolUses).toEqual(["current_time"]);
  });

  it("done stops streaming; error stops streaming and records message", () => {
    let s = chatReducer(initialChatState, { type: "user_message", text: "x" });
    expect(chatReducer(s, { type: "done" }).streaming).toBe(false);
    const e = chatReducer(s, { type: "error", message: "boom" });
    expect(e.streaming).toBe(false);
    expect(e.error).toBe("boom");
  });

  it("retry_turn resets last assistant msg, clears error, resumes streaming, keeps count", () => {
    let s = chatReducer(initialChatState, { type: "user_message", text: "hi" });
    s = chatReducer(s, { type: "delta", text: "Hel" });
    s = chatReducer(s, { type: "tool_use", name: "current_time" });
    s = chatReducer(s, { type: "error", message: "boom" });
    const r = chatReducer(s, { type: "retry_turn" });
    expect(r.messages).toHaveLength(2);
    expect(r.messages[1]).toMatchObject({ role: "assistant", text: "", toolUses: [] });
    expect(r.error).toBeNull();
    expect(r.streaming).toBe(true);
  });

  it("unknown action type returns the state unchanged", () => {
    const s = chatReducer(initialChatState, { type: "user_message", text: "hi" });
    expect(chatReducer(s, { type: "bogus_event" } as never)).toBe(s);
  });
});
