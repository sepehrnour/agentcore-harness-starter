import { describe, expect, it } from "vitest";
import { buildHarnessInput, translateHarnessStream } from "../src/harness.mjs";

function collect() {
  const frames = [];
  return { frames, write: (s) => frames.push(s) };
}
const parse = (frame) => JSON.parse(frame.replace(/^data: /, "").trim());

describe("buildHarnessInput", () => {
  it("sends only harnessArn, session id, and the prompt as a user message (no auth = no userId)", () => {
    const input = buildHarnessInput({ harnessArn: "arn:h", sessionId: "s".repeat(40), prompt: "hi" });
    expect(Object.keys(input).sort()).toEqual(["harnessArn", "messages", "runtimeSessionId"]);
    expect(input.messages).toEqual([{ role: "user", content: [{ text: "hi" }] }]);
  });
});

describe("translateHarnessStream", () => {
  async function* events(list) { for (const e of list) yield e; }

  it("maps deltas, tool use, usage, and terminal stop to the frozen contract", async () => {
    const { frames, write } = collect();
    await translateHarnessStream(events([
      { messageStart: { role: "assistant" } },
      { contentBlockStart: { start: { toolUse: { name: "get_forecast" } } } },
      { contentBlockDelta: { delta: { text: "Sun" } } },
      { contentBlockDelta: { delta: { text: "ny" } } },
      { metadata: { usage: { inputTokens: 5, outputTokens: 9 } } },
      { messageStop: { stopReason: "end_turn" } },
    ]), write, "sess-1");
    const parsed = frames.map(parse);
    expect(parsed[0]).toEqual({ type: "tool_use", name: "get_forecast" });
    expect(parsed[1]).toEqual({ type: "delta", text: "Sun" });
    expect(parsed[2]).toEqual({ type: "delta", text: "ny" });
    expect(parsed[3]).toMatchObject({ type: "done", meta: { usage: { inputTokens: 5, outputTokens: 9 }, stop_reason: "end_turn", session_id: "sess-1" } });
  });

  it("maps runtimeClientError to an error frame and still ends with done semantics", async () => {
    const { frames, write } = collect();
    await translateHarnessStream(events([
      { contentBlockDelta: { delta: { text: "par" } } },
      { runtimeClientError: { message: "boom internal" } },
    ]), write, "sess-1");
    const parsed = frames.map(parse);
    expect(parsed.at(-1).type).toBe("error");
    expect(parsed.at(-1).message).not.toContain("boom"); // no internal detail leaks
  });

  it("maps internalServerException to a sanitized error frame with zero done frames", async () => {
    const { frames, write } = collect();
    await translateHarnessStream(events([
      { contentBlockDelta: { delta: { text: "par" } } },
      { internalServerException: { message: "secret" } },
    ]), write, "sess-1");
    const parsed = frames.map(parse);
    expect(parsed.at(-1).type).toBe("error");
    expect(parsed.at(-1).message).not.toContain("secret"); // no internal detail leaks
    expect(parsed.filter((p) => p.type === "done")).toHaveLength(0);
  });

  it("emits a fallback done if the stream ends without a terminal stop", async () => {
    const { frames, write } = collect();
    await translateHarnessStream(events([{ contentBlockDelta: { delta: { text: "x" } } }]), write, "sess-1");
    expect(parse(frames.at(-1)).type).toBe("done");
  });

  it("does not emit done for a non-terminal tool_use message stop", async () => {
    const { frames, write } = collect();
    await translateHarnessStream(events([
      { messageStop: { stopReason: "tool_use" } },
      { contentBlockDelta: { delta: { text: "after" } } },
      { messageStop: { stopReason: "end_turn" } },
    ]), write, "sess-1");
    const parsed = frames.map(parse);
    expect(parsed.filter((p) => p.type === "done")).toHaveLength(1);
  });
});
