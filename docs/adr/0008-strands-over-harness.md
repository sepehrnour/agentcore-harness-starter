# ADR 0008: Strands on Runtime over AgentCore Harness

**Status:** Accepted 2026-07-06 — Amended 2026-07-06 (harness implemented as a variant)
**Context:** AgentCore Harness (`AWS::BedrockAgentCore::Harness`; CDK `CfnHarness` L1 in `aws-cdk-lib/aws-bedrockagentcore`, no L2 yet) is a managed agentic loop: the entire agent is declared in CloudFormation — model (Bedrock/OpenAI/Gemini/LiteLLM), system prompt, tools (Gateway with outbound OAuth, remote MCP, Browser, Code Interpreter, inline function schemas), skills sourced from Git/S3, memory (managed, or AgentCore Memory with per-strategy retrieval config), truncation strategies (sliding window / summarization), max iterations/tokens/timeout, and JWT auth. It runs on an AgentCore Runtime under the hood, so the template's streaming proxy pattern applies to it as well. The question is whether the template's core agent should be config-first (Harness) or code-first (Strands on Runtime).
**Decision:** Keep the code-first Strands agent as the template's core, because a reusable template's value is the escape hatch: full control of the loop and SSE event shapes, custom logic in-process (Harness `inlineFunction` declares only a schema — all real custom code must move behind Gateway targets), portable agent code, and a battle-tested path. Harness is recorded here as the config-first alternative, preferred when an agent is genuinely "prompt + declared tools + memory" with no custom loop logic — it deletes the entire packaging pipeline and `agent/` directory.
**Consequences:** Gained: full control over the agent loop, streaming event shapes, and in-process custom logic, plus portable code not locked to a CloudFormation-declared harness. Given up: the packaging pipeline (uv export, zip, vendored deps) that Harness would eliminate entirely for simpler "prompt + tools + memory" agents. Swapping is contained: the RuntimeStack is replaced by a `CfnHarness` and the proxy/web/auth/Memory/Gateway stacks are unchanged.
**Revisit when:** An agent built from this template turns out to be genuinely "prompt + declared tools + memory" with no custom loop logic, making Harness's config-first model a better fit than maintaining code-first packaging.

**Amendment (2026-07-06):** Strands remains the default; harness is no
longer just a documented alternative but a working variant, selected at
synth time with `--context agentVariant=harness` (default: `strands`). Both
variants synth in CI and are covered by the IAM guard. Additional
consequences of implementing the variant:

- The proxy translates `InvokeHarness`'s Converse-style streaming events
  (`contentBlockDelta`, `contentBlockStart(toolUse)`, `metadata`,
  `messageStop`, `runtimeClientError`) into this template's frozen SSE
  contract (`delta` / `tool_use` / `done` / `error`); the web client is
  unchanged. Server-side failures — `runtimeClientError` and any
  `*Exception` stream member (`internalServerException`,
  `validationException`) — translate to sanitized `error` SSE frames
  carrying a correlation id; they are never masked as a `done` frame.
- The trust boundary is held by construction: the proxy builds the
  `InvokeHarness` `messages` payload itself, so a caller can never supply
  `model`, `skills`, or `additionalParams` overrides.
- The harness's Gateway tool access uses an AgentCore Identity **OAuth2
  credential provider** built from the existing Cognito m2m client — this
  is the production-grade outbound-auth path recommended over raw
  environment secrets by the design spec's Components section, the
  `agent/src/agent_app/tools/gateway.py` docstring, and the README's
  post-deploy note.
- **Known limitation:** the proxy now passes `runtimeUserId` (the verified
  JWT `sub`) through to the harness on every invocation. What remains is
  that SigV4-invoked harnesses still can't thread that per-user identity
  into AgentCore Identity's per-user credential scoping (token-vault
  on-behalf-of flows) — that requires the inbound-JWT invocation path.
