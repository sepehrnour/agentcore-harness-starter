import { createSseParser } from "./sse";

export type StreamChatArgs = {
  baseUrl: string;
  token: string | null;
  prompt: string;
  sessionId: string;
  onEvent: (event: { type: string; [k: string]: unknown }) => void;
  fetchImpl?: typeof fetch;
};

export async function streamChat(args: StreamChatArgs): Promise<void> {
  const f = args.fetchImpl ?? fetch;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (args.token) headers.Authorization = `Bearer ${args.token}`;
  const res = await f(args.baseUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: args.prompt, sessionId: args.sessionId, actor_id: "dev" }),
  });
  if (!res.ok || !res.body) {
    args.onEvent({ type: "error", message: `Request failed (${res.status})` });
    return;
  }
  const parser = createSseParser((json) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      /* ignore malformed frames */
      return;
    }
    args.onEvent(parsed as { type: string; [k: string]: unknown });
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
  parser.push(decoder.decode());
}
