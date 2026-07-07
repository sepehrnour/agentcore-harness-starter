import { describe, expect, it } from "vitest";
import { streamChat } from "../client";

function sseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

describe("streamChat", () => {
  it("emits an error event when the response is not ok", async () => {
    const events: Array<{ type: string; [k: string]: unknown }> = [];
    const fetchImpl = (async () =>
      new Response(null, { status: 500 })) as unknown as typeof fetch;

    await streamChat({
      baseUrl: "http://example.test/",
      token: null,
      prompt: "hi",
      sessionId: "s1",
      onEvent: (e) => events.push(e),
      fetchImpl,
    });

    expect(events).toEqual([{ type: "error", message: "Request failed (500)" }]);
  });

  it("ignores malformed JSON frames but still delivers valid ones", async () => {
    const events: Array<{ type: string; [k: string]: unknown }> = [];
    const body = sseStream([
      "data: not-json\n\n",
      'data: {"type":"delta","text":"a"}\n\n',
    ]);
    const fetchImpl = (async () =>
      new Response(body, { status: 200 })) as unknown as typeof fetch;

    await streamChat({
      baseUrl: "http://example.test/",
      token: null,
      prompt: "hi",
      sessionId: "s1",
      onEvent: (e) => events.push(e),
      fetchImpl,
    });

    expect(events).toEqual([{ type: "delta", text: "a" }]);
  });
});
