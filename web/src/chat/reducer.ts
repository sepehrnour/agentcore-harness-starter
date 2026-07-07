export type Message = { role: "user" | "assistant"; text: string; toolUses: string[] };
export type ChatState = { messages: Message[]; streaming: boolean; error: string | null };
export type ChatAction =
  | { type: "user_message"; text: string }
  | { type: "delta"; text: string }
  | { type: "tool_use"; name: string }
  | { type: "done" }
  | { type: "error"; message: string }
  | { type: "reset_error" }
  | { type: "retry_turn" };

export const initialChatState: ChatState = { messages: [], streaming: false, error: null };

function withLastAssistant(state: ChatState, fn: (m: Message) => Message): ChatState {
  const messages = [...state.messages];
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant") return state;
  messages[messages.length - 1] = fn(last);
  return { ...state, messages };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "user_message":
      return {
        ...state,
        error: null,
        streaming: true,
        messages: [
          ...state.messages,
          { role: "user", text: action.text, toolUses: [] },
          { role: "assistant", text: "", toolUses: [] },
        ],
      };
    case "delta":
      return withLastAssistant(state, (m) => ({ ...m, text: m.text + action.text }));
    case "tool_use":
      return withLastAssistant(state, (m) => ({ ...m, toolUses: [...m.toolUses, action.name] }));
    case "done":
      return { ...state, streaming: false };
    case "error":
      return { ...state, streaming: false, error: action.message };
    case "reset_error":
      return { ...state, error: null };
    case "retry_turn": {
      const reset = withLastAssistant(state, (m) => ({ ...m, text: "", toolUses: [] }));
      return { ...reset, error: null, streaming: true };
    }
    default:
      return state;
  }
}
