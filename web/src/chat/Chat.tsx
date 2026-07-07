import { useState, type FormEvent } from "react";
import { useChat } from "./useChat";

export function Chat({ getToken }: { getToken: () => string | null }) {
  const { state, send, retry } = useChat(getToken);
  const [draft, setDraft] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || state.streaming) return;
    setDraft("");
    void send(text);
  };

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: 16, fontFamily: "system-ui" }}>
      <h1>AgentCore Chat</h1>
      <div>
        {state.messages.map((m, i) => (
          <div key={i} style={{ margin: "12px 0" }}>
            <strong>{m.role === "user" ? "You" : "Assistant"}</strong>
            {m.toolUses.map((t) => (
              <em key={t} style={{ marginLeft: 8, opacity: 0.7 }}>[tool: {t}]</em>
            ))}
            <div style={{ whiteSpace: "pre-wrap" }}>{m.text || (state.streaming && i === state.messages.length - 1 ? "…" : "")}</div>
          </div>
        ))}
      </div>
      {state.error && (
        <div role="alert" style={{ color: "crimson" }}>
          {state.error} <button onClick={retry}>Retry</button>
        </div>
      )}
      <form onSubmit={submit} style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Say something…"
          style={{ flex: 1, padding: 8 }}
          disabled={state.streaming}
        />
        <button type="submit" disabled={state.streaming}>Send</button>
      </form>
    </div>
  );
}
