# ADR 0001: No AppSync, with a documented fan-out upgrade path

**Status:** Accepted 2026-07-06
**Context:** The template needs a browser-facing channel for streaming agent turns. The question is whether that channel should include a pub/sub fan-out layer (AppSync) from the start, or plain point-to-point streaming.
**Decision:** The core template has no pub/sub layer: streaming is point-to-point SSE and the only live viewer of a turn is the connection that requested it. Multi-device mid-turn mirroring is not critical for a 1:1 chatbot (second devices catch up from Memory on load — the same behavior flagship chat products ship). Runtime streams SSE natively; AppSync would re-broadcast chunks through GraphQL for extra cost/latency, and only earns its place for multi-device fan-out.

The documented additive upgrade for when the product shape changes (supervisor dashboard live-watching conversations, shared multi-user sessions, long-running turns where device-switching mid-turn is normal):
- **Async tee at the proxy** — the proxy keeps piping SSE to the requester unchanged and concurrently fire-and-forget publishes chunks to a pub/sub channel. Publishes are never awaited on the response path, so the user's hot path gains no latency; a pub/sub outage degrades to "observers see nothing," never to a broken primary stream.
- **AppSync Events** (WebSocket pub/sub, no GraphQL schema) as the channel layer: channels per conversation (`/conversations/{userId}/{sessionId}`), Cognito-scoped subscribe auth (users own their channels; a supervisor group claim grants wildcard read).
- **Batching** — publish ~150ms windows of token deltas, not per-token, to cut per-message cost an order of magnitude with no perceptible observer lag (~100–300ms behind live).
- The rejected variant is mirror-first (requester also receives via subscription): that puts pub/sub on the hot path and is where AppSync's chat latency/cost problems come from.

**Consequences:** Gained: no GraphQL schema, no extra broadcast hop, no added latency or cost on the hot path for the common 1:1 case. Given up: no built-in multi-device live mirroring or supervisor live-watch out of the box; adding it later requires wiring the async tee and AppSync Events channel layer.
**Revisit when:** A supervisor dashboard needs to live-watch conversations, shared multi-user sessions are required, or long-running turns make mid-turn device-switching a normal user expectation.
