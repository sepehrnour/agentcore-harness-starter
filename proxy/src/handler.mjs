import { InvokeHarnessCommand } from "@aws-sdk/client-bedrock-agentcore";
import { scopeSessionId } from "./session.mjs";
import { buildHarnessInput, translateHarnessStream } from "./harness.mjs";

function respondJson(stream, statusCode, obj) {
  stream.statusCode = statusCode;
  stream.setContentType("application/json");
  stream.write(JSON.stringify(obj));
  stream.end();
}

// No auth (see README's "No auth (by design)" section): this proxy accepts
// any caller. It gates on method + request shape only.
export function createHandler({ client, env }) {
  return async function handle(event, responseStream) {
    const method = event.requestContext?.http?.method ?? "";
    if (method !== "POST") {
      return respondJson(responseStream, 405, { error: "method not allowed" });
    }

    let prompt, sessionId;
    try {
      const body = JSON.parse(event.body ?? "{}");
      prompt = body.prompt;
      sessionId = scopeSessionId(body.sessionId);
      if (typeof prompt !== "string" || !prompt.trim()) throw new Error("empty prompt");
    } catch {
      return respondJson(responseStream, 400, { error: "bad request" });
    }

    responseStream.setContentType("text/event-stream");
    try {
      const result = await client.send(new InvokeHarnessCommand(
        buildHarnessInput({ harnessArn: env.HARNESS_ARN, sessionId, prompt }),
      ));
      await translateHarnessStream(result.stream, (frame) => responseStream.write(frame), sessionId);
      return; // finally-block still ends the stream
    } catch (err) {
      console.error(JSON.stringify({ level: "error", msg: "stream failed", err: String(err) }));
      responseStream.write(
        `data: ${JSON.stringify({ type: "error", message: "Stream interrupted. Please retry.", correlation_id: event.requestContext?.requestId ?? "n/a" })}\n\n`,
      );
    } finally {
      responseStream.end();
    }
  };
}
