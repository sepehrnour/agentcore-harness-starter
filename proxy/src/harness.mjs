// Trust boundary (Global Constraints): the proxy NEVER forwards caller-supplied
// fields into InvokeHarness other than the prompt text mapped into `messages`.
// `model`, `skills`, `additionalParams`, etc. are never constructible by
// callers — buildHarnessInput's parameter list is the only surface, and it
// emits exactly these three keys. There is no `runtimeUserId`: this kit has
// no auth (see README's "No auth (by design)" section), so there is no
// verified identity to attach to the invocation.
export function buildHarnessInput({ harnessArn, sessionId, prompt }) {
  return {
    harnessArn,
    runtimeSessionId: sessionId,
    messages: [{ role: "user", content: [{ text: prompt }] }],
  };
}

// InvokeHarness "Streaming response format" (devguide): messageStart,
// contentBlockStart, contentBlockDelta (delta.text), contentBlockStop,
// messageStop (stopReason), metadata (usage), runtimeClientError.
// Every stopReason other than "tool_use" ends the turn (tool_use means the
// harness will keep streaming further content blocks for the next tool round).
function isTerminalStopReason(stopReason) {
  return stopReason !== "tool_use";
}

function frame(write, obj) {
  write(`data: ${JSON.stringify(obj)}\n\n`);
}

export async function translateHarnessStream(stream, write, sessionId) {
  let usage;
  let stopReason;
  let done = false;

  const emitDone = () => {
    if (done) return;
    done = true;
    frame(write, { type: "done", meta: { usage, stop_reason: stopReason, session_id: sessionId } });
  };

  try {
    for await (const event of stream) {
      if (event.contentBlockStart?.start?.toolUse) {
        frame(write, { type: "tool_use", name: event.contentBlockStart.start.toolUse.name });
      } else if (event.contentBlockDelta?.delta?.text !== undefined) {
        frame(write, { type: "delta", text: event.contentBlockDelta.delta.text });
      } else if (event.metadata?.usage) {
        usage = event.metadata.usage;
      } else if (event.messageStop) {
        stopReason = event.messageStop.stopReason;
        if (isTerminalStopReason(stopReason)) {
          emitDone();
        }
      } else {
        // Error members multiplexed into the stream union: runtimeClientError,
        // internalServerException, validationException (dist-types
        // InvokeHarnessStreamOutput — exactly these plus $unknown). Any of them
        // becomes a sanitized error frame; the real message stays server-side
        // (console.error only), and no done frame follows.
        const errorKey = Object.keys(event).find(
          (k) => k === "runtimeClientError" || k.endsWith("Exception"),
        );
        if (errorKey) {
          console.error(JSON.stringify({ level: "error", msg: "harness stream error", kind: errorKey, err: event[errorKey]?.message }));
          frame(write, { type: "error", message: "Stream interrupted. Please retry.", correlation_id: sessionId ?? "n/a" });
          done = true;
          return;
        }
        // benign ignored events (messageStart, contentBlockStop, $unknown, ...) fall through
      }
    }
  } catch (err) {
    console.error(JSON.stringify({ level: "error", msg: "harness stream failed", err: String(err) }));
    frame(write, { type: "error", message: "Stream interrupted. Please retry.", correlation_id: sessionId ?? "n/a" });
    done = true;
    return;
  }

  // Guarantee exactly one "done" per stream even if the harness stream ended
  // without a terminal messageStop (e.g. connection closed early).
  emitDone();
}
