import { useCallback, useReducer, useRef } from "react";
import { streamChat } from "./client";
import { chatReducer, initialChatState, type ChatAction } from "./reducer";

const API_BASE = import.meta.env.VITE_API_BASE ?? "/api";

type StreamAction = Extract<ChatAction, { type: "delta" | "tool_use" | "done" | "error" }>;

function isStreamAction(e: { type: string; [k: string]: unknown }): e is StreamAction {
  return e.type === "delta" || e.type === "tool_use" || e.type === "done" || e.type === "error";
}

export function useChat(getToken: () => string | null) {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);
  const sessionId = useRef(crypto.randomUUID());
  const lastPrompt = useRef("");

  const runStream = useCallback(async (prompt: string, retriesLeft: number) => {
    let sawError = false;
    await streamChat({
      baseUrl: API_BASE,
      token: getToken(),
      prompt,
      sessionId: sessionId.current,
      onEvent: (e) => {
        if (e.type === "error") sawError = true;
        if (isStreamAction(e)) dispatch(e);
      },
    }).catch(() => { sawError = true; });
    if (sawError && retriesLeft > 0) {
      dispatch({ type: "retry_turn" }); // wipe partial deltas from the failed attempt
      await runStream(prompt, retriesLeft - 1); // one silent retry (spec)
    } else if (sawError) {
      dispatch({ type: "error", message: "Connection lost. Use Retry." });
    }
  }, [getToken]);

  const send = useCallback(async (prompt: string) => {
    lastPrompt.current = prompt;
    dispatch({ type: "user_message", text: prompt });
    await runStream(prompt, 1);
  }, [runStream]);

  const retry = useCallback(() => {
    if (!lastPrompt.current) return;
    dispatch({ type: "retry_turn" }); // reuse the existing turn instead of appending a new one
    void runStream(lastPrompt.current, 0);
  }, [runStream]);

  return { state, send, retry };
}
