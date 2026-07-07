# Decisions

Starter-scoped decision log. The parent template this kit was carved from
(`agentcore-template`) carries full ADRs for the production-shaped variant;
these four entries cover only what is true of THIS repo.

## 1. Managed harness over a code-first agent

**Decision:** The entire agent is CloudFormation config — one `CfnHarness`
in `infra/lib/harness-stack.ts`. There is no agent application code in this
repo at all.

**Why:** No L2 construct exists for `AWS::BedrockAgentCore::Harness`, so
that stack is effectively the hand-rolled L2 (schema-verified properties +
least-privilege execution role). The harness is powered by Strands
internally, and export-to-Strands is the escape hatch if you outgrow the
config-first model. The parent template has the full code-first Strands
variant (packaging pipeline, custom loop, in-process tools).

**Revisit when:** You need custom loop logic or in-process code — then
export to Strands or lift the parent template's RuntimeStack path.

## 2. Direct SSE streaming, no AppSync

**Decision:** Streaming is point-to-point: `InvokeHarness` → Lambda proxy →
SSE to the browser. No pub/sub layer.

**Why:** `InvokeHarness` streams natively, but browsers can't consume it
directly — the AgentCore data plane serves no CORS headers, and browsers
speak SSE, not AWS eventstreams. The proxy (`proxy/src/harness.mjs`)
translates the Converse-style event stream into a small frozen SSE contract.
AppSync would add a broadcast hop, cost, and latency, and only earns its
place for multi-device fan-out — recipe thinking for that upgrade lives in
the parent template's ADR 0001.

**Revisit when:** Multiple devices or observers must watch the same turn
live. The README's "Coming from AppSync + DynamoDB?" section describes how
the harness relates to an existing AppSync/DynamoDB architecture: fan-out
and hydration remain AppSync-shaped jobs, app-domain storage remains a
database job, and the harness's managed memory is the agent's context
store rather than an application read-model.

## 3. No auth, by design

**Decision:** The proxy's Function URL is public — no Cognito, no JWT
verification, no sign-in step. CORS is wide open.

**Why:** Hackathon-grade speed: `git clone` → working demo with zero
identity plumbing. The budget alarm (ObservabilityStack, `budgetUsd`
context) is the only cost backstop. Sessions are client-chosen
`anon:<uuid>` ids with **no cross-user isolation** — the regex in
`proxy/src/session.mjs` blocks injection characters, nothing more. The
parent template has the complete Cognito + JWT-verifying proxy +
sub-scoped-sessions pattern to lift when it matters.

**Revisit when:** Real users, unattended deployments, or anything beyond a
demo — add auth first.

## 4. Default managed memory, no tools

**Decision:** The `CfnHarness` declares no `tools` prop and no `memory`
prop.

**Why:** This is the deliberate floor. Omitting `memory` is not "no
memory" — the harness falls back to its default managed memory (short- and
long-term, persisted across sessions) with zero IaC. Omitting `tools` keeps
the IAM surface minimal. The README's extension recipes show exactly how to
add built-in browser/code-interpreter tools, bring your own Memory, or wire
Gateway/MCP tools.

**Revisit when:** Your project needs a tool — follow the matching recipe.
