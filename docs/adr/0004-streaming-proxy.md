# ADR 0004: Streaming Lambda proxy between browser and agent

**Status:** Accepted 2026-07-06
**Context:** The browser needs to consume streaming agent output, but AgentCore's data plane serves no CORS headers, so browsers cannot call `InvokeAgentRuntime` directly. The question is what sits between the browser and the AgentCore Runtime to bridge this gap.
**Decision:** Use a Lambda Function URL with `RESPONSE_STREAM` as a streaming proxy — the smallest thing that works. The proxy is a single-purpose Node 22 Lambda: reject non-POST, verify the bearer JWT, call `InvokeAgentRuntime` with the request payload, and pipe the SSE byte stream to the response unmodified. Auth failures return 401 before streaming begins; mid-stream failures emit a typed SSE `error` event.

**Session scoping (security-critical):** the client never controls the raw runtime session id. The proxy derives it as `{cognito sub}:{client session id}` and passes the Cognito `sub` as the Memory actor id, so one user can never resume or read another user's session by guessing ids. All session-scoped resources (Runtime session, Memory events) inherit this namespacing.
**Consequences:** Gained: browsers get CORS-friendly streaming access to the agent without AppSync or a WebSocket layer, and session ids are unforgeable across users. Given up: an extra hop (Lambda) between browser and Runtime, and the proxy becomes a piece of security-critical code that must be maintained (JWT verification, session-id derivation) rather than delegating that entirely to the platform.
**Revisit when:** AgentCore's data plane adds native CORS/browser support, or the fan-out needs of ADR 0001 require replacing/augmenting this proxy with a pub/sub channel.
