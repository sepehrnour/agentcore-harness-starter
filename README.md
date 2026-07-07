# AgentCore Harness Hackathon Starter

Deploy a production-shaped, managed-loop AWS Bedrock AgentCore **Harness**
agent with a streaming web chat UI in one `cdk deploy` — no agent code to
write, no container to build, no auth to wire up before your first demo.

This is a hackathon starter, not a production template: it trades away auth
entirely (see [No auth (by design)](#-no-auth-by-design) below) to get you
from `git clone` to a working chat demo as fast as possible. It is carved
from a fuller production-shaped template — see
[Hackathon extension points](#hackathon-extension-points) for how to grow
back into that when the hackathon is over.

## What the harness gives you by default

AgentCore Harness (`AWS::BedrockAgentCore::Harness`) is a fully-managed
agentic loop — you declare it, AWS runs it. Out of the box, every harness
gives you:

- **Stateful sessions in an isolated Firecracker microVM** — each session
  gets its own filesystem and shell, isolated from every other session.
- **Short- and long-term memory, and files, persisted across sessions by
  default** — no memory store to provision or wire up yourself.
- **A pinned default model** — Claude Sonnet 4.6. This kit pins the model id
  explicitly via `infra/cdk.json`'s `modelId` context key (default
  `us.anthropic.claude-sonnet-5`) rather than hardcoding it in the stack.
- **Any Bedrock/OpenAI/Gemini/LiteLLM model, with mid-session provider
  switching** — the model is config, not code.
- **Built-in browser and code interpreter tools** — declare them, don't
  build them (see the extension recipes below).
- **Tools via AgentCore Gateway or remote MCP servers** — bring your own
  tool surface without writing a tool-calling loop.
- **Skills from a Git repo, S3, or a curated AWS skill catalog** — drop-in
  capabilities, no redeploy of agent code required.
- **Automatic tracing via AgentCore Observability** — spans show up without
  instrumenting anything yourself.
- **Immutable versions and named endpoints** — safe iteration without
  breaking a running demo.
- **A `InvokeHarness` Step Functions state** — orchestrate the harness from
  a state machine if your hackathon project needs one.
- **An export-to-Strands escape hatch** — if you outgrow the config-first
  model, you can graduate to a code-first agent without starting over (see
  `docs/DECISIONS.md` §1).
- **No separate charge for the harness itself** — you pay for the
  underlying Bedrock/Runtime/Memory consumption, not an extra "harness" line
  item.

## What this kit adds on top

- **Schema-verified `CfnHarness` IaC.** There is **no L2 construct** for
  Harness in `aws-cdk-lib` — no alpha package exists for it. `infra/lib/harness-stack.ts`
  is effectively the hand-rolled L2: an execution role built from the
  harness-security devguide's sample policy, scoped down to exactly what
  this bare harness needs (see `AGENTS.md` for the verify-before-author
  command used to confirm every property name and enum value against the
  live CloudFormation schema).
- **A JWT-free streaming proxy** (Lambda Function URL, `RESPONSE_STREAM`)
  that calls `InvokeHarness` and translates its Converse-style event stream
  into a small frozen SSE contract the web client understands.
- **A React chat UI** that speaks that SSE contract and handles retries.
- **A mechanical IAM guard test** (`infra/test/iam-guard.test.ts`) that fails
  the build if any stack's IAM policy uses a wildcard action, a
  non-allowlisted `Resource: "*"`, or an AWS managed policy on an authored
  role.
- **CI** (`.github/workflows/ci.yml`) that runs all three suites and a full
  `cdk synth` on every push/PR.

**Default managed memory, no tools wired.** The harness in this kit is
declared with **no `tools` prop and no `memory` prop at all**. Omitting
`memory` doesn't disable it — it means the harness uses its own default
*managed* memory (the short-/long-term persistence described above), which
is exactly the point: you get memory for free with zero IaC. The harness
also ships with **no tools** beyond what's built into the model itself —
this is deliberately the leanest possible starting point. The
[extension recipes](#hackathon-extension-points) below show exactly how to
add built-in tools, bring your own Memory, or wire up Gateway/MCP tools when
your hackathon project needs them.

## ⚠️ No auth (by design)

**The proxy's Function URL is public.** There is no Cognito, no JWT
verification, no sign-in step anywhere in this kit. Anyone who has the
deployed proxy URL can invoke your harness and spend your Bedrock tokens.

This is an intentional hackathon-speed tradeoff, not an oversight:

- Session ids are **client-chosen** (the browser generates a UUID). There is
  **no cross-user isolation guarantee** — the regex validation in
  `proxy/src/session.mjs` blocks injection characters, nothing more.
- The `ObservabilityStack`'s monthly budget alarm (`infra/cdk.json`'s
  `budgetUsd`, default $50) is your only cost backstop. Set an `alarmEmail`
  context value if you want to actually be notified.
- **Before you show this to real users, or leave it running unattended, add
  auth.** The parent template this kit was carved from
  (`agentcore-template`) has the complete pattern to lift: a Cognito user
  pool, a JWT-verifying proxy, and `sub`-scoped session ids so one user can
  never resume another user's session. Bringing it back is a proxy change
  (verify the bearer token, derive `${sub}:${clientSessionId}` instead of
  `anon:${clientSessionId}`) plus an `AuthStack` CDK stack in front of it.

## Architecture

```
┌──────────┐     ┌────────────────────┐     ┌──────────────────┐
│ Browser  │────▶│ CloudFront + S3    │     │                  │
│ (chat UI)│     │ (static web assets)│     │                  │
└────┬─────┘     └────────────────────┘     │                  │
     │                                       │                  │
     │  POST (SSE response)                  │                  │
     ▼                                       │                  │
┌─────────────────────────┐   InvokeHarness  │  AgentCore       │
│ Lambda Function URL     │─────────────────▶│  Harness         │
│ (proxy, RESPONSE_STREAM)│                  │  (microVM loop)  │
└─────────────────────────┘                  │                  │
                                              │  ├─ Bedrock model│
                                              │  ├─ Gateway (opt)│
                                              │  └─ Memory       │
                                              └──────────────────┘
```

Three CDK stacks: **harness** (the `CfnHarness` + its execution role),
**edge** (the streaming proxy Lambda + Function URL + the CloudFront/S3 web
hosting), **observability** (a CloudWatch dashboard + a monthly budget
alarm). `infra/bin/app.ts` wires exactly these three, in that dependency
order.

## Prerequisites

- An AWS account with credentials configured (`aws configure` / SSO / etc).
- **Bedrock model access enabled** for the configured `modelId` — go to the
  Bedrock console → **Model access** and enable it before you deploy or
  invoke. Skipping this produces an `AccessDeniedException` at invoke time,
  not at deploy time.
- Node 22 (see `.nvmrc`).
- A region where AgentCore Harness is generally available. Examples in this
  repo use `us-west-2` and `us-east-1`; check current availability before
  picking a region via `infra/cdk.json`'s `region` context key.
- `cdk bootstrap` run once per account/region (see Deploy, below).

## Deploy

```bash
# 1. Build the web UI (its dist/ is what CDK ships to S3)
cd web && npm ci && npm run build

# 2. Install infra deps and bootstrap (first time only, per account/region)
cd ../infra && npm ci && npx cdk bootstrap

# 3. Deploy all three stacks
npx cdk deploy --all
```

### Post-deploy checklist

1. **Invoke via the proxy and confirm streaming.** Grab the `ProxyUrl`
   output from the `edge` stack and `curl` it (or just open the deployed
   `WebUrl` and send a message) — confirm you see incremental `delta`
   frames followed by a `done` frame, not one big blocking response.
2. **If you add a Gateway tool later** (see extension recipes), test a tool
   call end to end. An `AccessDenied` there almost always means the OAuth
   provider's token-vault ARN or the `harness_<name>-*` workload-identity
   name pattern in `infra/lib/harness-stack.ts` needs adjusting to the
   service's actual generated names — these can't be verified before a real
   deploy assigns them.
3. There is no CORS or callback-URL step to do here — the Function URL's
   CORS is deliberately wide open (`allowedOrigins: ["*"]`) so the deployed
   web UI works immediately with zero post-deploy config. See
   [No auth (by design)](#-no-auth-by-design) for why that's a tradeoff, not
   a mistake.

## Hackathon extension points

All of these are one-prop changes to `infra/lib/harness-stack.ts`'s
`CfnHarness` call (`infra/test/harness-stack.test.ts` has the current
baseline assertions to extend alongside any of these).

### 1. Add skills from a Git repo (fastest way to add capability)

```ts
const harness = new bedrockagentcore.CfnHarness(this, "Harness", {
  // ...existing props...
  skills: [{ git: { url: "https://github.com/you/your-skills-repo.git" } }],
});
```

No redeploy of agent code, no packaging pipeline — the harness clones the
repo itself.

### 2. Add the built-in browser and/or code interpreter tools

These were deliberately left out of the baseline (see "Default managed
memory, no tools wired" above) to keep the starting IAM surface minimal.
Live schema (verified via the `describe-type` command in `AGENTS.md`): tool
types are snake_case, and both built-ins take an *optional* ARN — omit it
to use the AWS-owned default resource:

```ts
tools: [
  { type: "agentcore_browser", config: { agentCoreBrowser: {} } },
  { type: "agentcore_code_interpreter", config: { agentCoreCodeInterpreter: {} } },
],
```

Add the matching least-privilege IAM statements to `HarnessRole` (from the
harness-security devguide's sample execution role policy):

```ts
role.addToPolicy(new iam.PolicyStatement({
  sid: "AgentCoreBrowserDefault",
  actions: [
    "bedrock-agentcore:StartBrowserSession", "bedrock-agentcore:StopBrowserSession",
    "bedrock-agentcore:GetBrowserSession", "bedrock-agentcore:ListBrowserSessions",
    "bedrock-agentcore:UpdateBrowserStream",
    "bedrock-agentcore:ConnectBrowserAutomationStream", "bedrock-agentcore:ConnectBrowserLiveViewStream",
  ],
  resources: [`arn:aws:bedrock-agentcore:${ctx.region}:aws:browser/*`],
}));
role.addToPolicy(new iam.PolicyStatement({
  sid: "AgentCoreCodeInterpreterDefault",
  actions: [
    "bedrock-agentcore:StartCodeInterpreterSession", "bedrock-agentcore:StopCodeInterpreterSession",
    "bedrock-agentcore:GetCodeInterpreterSession", "bedrock-agentcore:ListCodeInterpreterSessions",
    "bedrock-agentcore:InvokeCodeInterpreter",
  ],
  resources: [`arn:aws:bedrock-agentcore:${ctx.region}:aws:code-interpreter/*`],
}));
```

### 3. Bring your own AgentCore Memory

The default managed memory (see above) is enough for most hackathon demos.
If you need a customer-owned Memory resource instead (e.g. custom retrieval
strategies), add a `MemoryStack` that creates an `AWS::BedrockAgentCore::Memory`
and wire its ARN in:

```ts
memory: { agentCoreMemoryConfiguration: { arn: memoryArn } },
```

...plus a data-plane IAM statement on `HarnessRole` scoped to that ARN:

```ts
role.addToPolicy(new iam.PolicyStatement({
  sid: "MemoryDataPlane",
  actions: [
    "bedrock-agentcore:CreateEvent", "bedrock-agentcore:DeleteEvent",
    "bedrock-agentcore:GetEvent", "bedrock-agentcore:ListEvents",
    "bedrock-agentcore:RetrieveMemoryRecords",
  ],
  resources: [memoryArn],
}));
```

### 4. Custom tools via AgentCore Gateway / MCP servers

For real tool integrations (calling your own APIs, wrapping internal
services) you want AgentCore Gateway, not `inlineFunction` (which only
declares a schema — real logic has to live behind a Gateway target anyway).
The parent template this kit was carved from
(`agentcore-template`) has the complete, working pattern to lift: a
`GatewayStack` with sample MCP tools, a Cognito m2m client, and an
AgentCore Identity OAuth2 credential provider wired as the harness's
outbound auth for the Gateway tool. Copy that stack plus the
`agentcore_gateway` tool block and `OutboundAuth` config, and you have
authenticated custom tools without hand-rolling OAuth plumbing.

### 5. Per-invocation overrides

`InvokeHarness` accepts per-call overrides (e.g. swapping the model or
system prompt for a single turn) without touching the CDK-declared
baseline — see the harness devguide's `InvokeHarness` reference for the
full set of overridable fields, and `proxy/src/harness.mjs`'s
`buildHarnessInput` for where this kit's proxy would need to grow a new
field to pass one through (today it deliberately only forwards
`harnessArn` / `runtimeSessionId` / `messages` — see the trust-boundary
comment there).

## Coming from AppSync + DynamoDB (Strands-on-Lambda)?

A common existing shape is Strands running in Lambda resolvers behind
AppSync, with DynamoDB storage. The harness overlaps with parts of that
architecture but not all of it — the overlap is clearest viewed as jobs
rather than services:

| Job | How it relates to the harness |
| --- | --- |
| Agent loop (Strands in Lambda) | This is the job the harness performs: the loop is configuration, sessions are stateful microVMs, and there is no Lambda duration ceiling or dependency-heavy cold start. Internally it runs Strands, and an export-to-Strands escape hatch exists. |
| Streaming to the requester (publish-chunks-as-AppSync-mutations) | That pattern exists because Lambda cannot stream a response through AppSync. `InvokeHarness` streams natively, so the workaround's original motivation no longer applies. A relay that calls `InvokeHarness` and republishes chunks to an existing subscription channel is ~100 lines — the event translation in `proxy/src/harness.mjs` is that logic — and leaves AppSync clients unchanged. |
| Multi-device live sync + hydration | Outside the harness's scope: `InvokeHarness` streams to the single caller connection. Fan-out to other devices and hydration-on-open remain pub/sub and query jobs, which is what AppSync subscriptions and resolvers are built for. |
| App-domain storage (users, entitlements, conversation lists) | Outside AgentCore's scope entirely — this remains a database job (DynamoDB or otherwise). |
| Conversation transcripts | Two stores with different purposes can coexist: the harness's managed memory serves the *agent* (context, summaries across sessions) and is not shaped like an app read-model (no GSIs, no flexible queries); a display transcript written by the relay serves the *application*. Systems that treat these as separate roles avoid reconciliation problems. |

Related characteristics worth knowing about: a `runtimeSessionId` maps to
one stateful microVM, so concurrent turns from multiple devices into the
same session interleave unless something serializes them; `runtimeUserId`
flows through for memory scoping, while per-user *credential* scoping
(Identity token-vault on-behalf-of) is only available on the inbound-JWT
invocation path, not SigV4; and harness sessions bill microVM time with a
configurable idle lifecycle — a different cost model from per-invoke
Lambda.

## Local dev

The managed loop runs in AWS — there is no local harness to run. The only
thing you can meaningfully iterate on locally is the chat UI:

```bash
just dev-web    # or: cd web && npm run dev
```

Point `VITE_API_BASE` (in `web/.env`, copy from `web/.env.example`) at your
deployed proxy's Function URL to talk to a real harness while iterating on
the UI.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `AccessDeniedException` calling the model | Bedrock model access isn't enabled for the configured `modelId` in this account/region — enable it in the Bedrock console under Model access. |
| `AccessDenied` on a Gateway tool call (if you've added one) | The OAuth provider's token-vault ARN or the `harness_<name>-*` workload-identity name pattern doesn't match what the service actually generated — these are documented assumptions in `infra/lib/harness-stack.ts` that need adjusting post-deploy. |
| Proxy returns `400 bad request` | Malformed body, missing/empty `prompt`, or a `sessionId` that fails the client-id regex (`^[A-Za-z0-9-]{16,64}$`) in `proxy/src/session.mjs`. |
| Chat UI can't reach the proxy at all | `VITE_API_BASE` isn't pointed at the deployed Function URL, or you're running `dev-web` without a deployed backend. |
| Anyone can hit my endpoint / I'm worried about cost | Expected — see [No auth (by design)](#-no-auth-by-design). Tighten the budget alarm, or add auth back from the parent template. |

## Code census

- Agent logic: **0 lines** — the entire agent is CloudFormation-declared
  config (`infra/lib/harness-stack.ts`), not application code.
- Stacks: **3** (harness, edge, observability).
- The only hand-written application code in this kit is the streaming proxy
  bridge (`proxy/src/`, ~180 lines) and the demo chat UI (`web/src/`, ~230
  lines).

## Further reading

- `docs/DECISIONS.md` — this starter's four architecture decisions (managed
  harness over code-first agent, direct SSE streaming over AppSync, no auth
  by design, default managed memory with no tools) with the reasoning and
  revisit triggers for each.
- The parent template repo (`agentcore-template`) — the production-shaped
  variant this kit was carved from: full ADRs, the code-first Strands agent
  path, Cognito auth, Gateway with sample MCP tools, and customer-owned
  Memory — all lift-ready patterns for growing past this starter.
- `AGENTS.md` — dense, fact-checked context for coding agents extending
  this kit (hard-won facts, file map, extension recipes).
