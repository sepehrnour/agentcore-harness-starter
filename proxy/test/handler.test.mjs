import { describe, expect, it } from "vitest";
import { createHandler } from "../src/handler.mjs";

function makeStream() {
  const chunks = [];
  return {
    chunks,
    setContentType(ct) { this.contentType = ct; },
    write(c) { chunks.push(Buffer.from(c)); },
    end() { this.ended = true; },
  };
}

const env = { HARNESS_ARN: "arn:aws:bedrock-agentcore:us-east-1:1:harness/h1" };

function makeEvent(overrides = {}) {
  return {
    requestContext: { http: { method: "POST" } },
    body: JSON.stringify({ prompt: "hi", sessionId: "11111111-1111-4111-8111-111111111111" }),
    ...overrides,
  };
}

describe("createHandler", () => {
  it("405s non-POST before any SDK work", async () => {
    const handler = createHandler({
      client: { send: async () => { throw new Error("must not be called"); } },
      env,
    });
    const stream = makeStream();
    await handler(makeEvent({ requestContext: { http: { method: "GET" } } }), stream);
    expect(stream.statusCode).toBe(405);
  });

  it("400s on a malformed body", async () => {
    const handler = createHandler({ client: { send: async () => ({}) }, env });
    const stream = makeStream();
    await handler(makeEvent({ body: "{not json" }), stream);
    expect(stream.statusCode).toBe(400);
  });

  it("400s on an invalid client session id", async () => {
    const handler = createHandler({
      client: { send: async () => { throw new Error("must not be called"); } },
      env,
    });
    const stream = makeStream();
    await handler(
      makeEvent({ body: JSON.stringify({ prompt: "hi", sessionId: "evil:other-user" }) }),
      stream,
    );
    expect(stream.statusCode).toBe(400);
  });

  it("invokes InvokeHarness with an anon-scoped session id and translates the stream", async () => {
    let sentCommandName, sent;
    async function* harnessEvents() {
      yield { contentBlockDelta: { delta: { text: "hi" } } };
      yield { messageStop: { stopReason: "end_turn" } };
    }
    const handler = createHandler({
      client: {
        send: async (cmd) => {
          sentCommandName = cmd.constructor.name;
          sent = cmd.input;
          return { stream: harnessEvents() };
        },
      },
      env,
    });
    const stream = makeStream();
    await handler(makeEvent(), stream);
    expect(sentCommandName).toBe("InvokeHarnessCommand");
    expect(sent.harnessArn).toBe(env.HARNESS_ARN);
    expect(sent.runtimeSessionId).toBe("anon:11111111-1111-4111-8111-111111111111");
    expect(sent.runtimeUserId).toBeUndefined();
    expect(sent.messages).toEqual([{ role: "user", content: [{ text: "hi" }] }]);
    const body = Buffer.concat(stream.chunks).toString();
    expect(body).toContain('"type":"delta"');
    expect(body).toContain('"type":"done"');
    expect(stream.ended).toBe(true);
  });

  it("emits a typed SSE error event when the harness stream fails mid-stream", async () => {
    async function* failing() {
      yield { contentBlockDelta: { delta: { text: "par" } } };
      throw new Error("harness died");
    }
    const handler = createHandler({
      client: { send: async () => ({ stream: failing() }) },
      env,
    });
    const stream = makeStream();
    await handler(makeEvent(), stream);
    const body = Buffer.concat(stream.chunks).toString();
    expect(body).toContain('"type":"error"');
    expect(stream.ended).toBe(true);
  });

  it("emits a typed SSE error event when InvokeHarness itself throws", async () => {
    const handler = createHandler({
      client: { send: async () => { throw new Error("network blip"); } },
      env,
    });
    const stream = makeStream();
    await handler(makeEvent(), stream);
    const body = Buffer.concat(stream.chunks).toString();
    expect(body).toContain('"type":"error"');
    expect(stream.ended).toBe(true);
  });
});
