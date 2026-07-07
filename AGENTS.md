# AGENTS.md

Dense, factual context for coding agents (Claude Code etc.) extending this
kit. If you're a human, read `README.md` first; come back here when you're
about to write code.

## Commands

```bash
just test          # proxy + web + infra unit suites (must stay green)
just synth          # cdk synth --all --quiet — must produce EXACTLY 3 stacks
just test-proxy      # cd proxy; npm test           (vitest)
just test-web        # cd web; npm test -- --run    (vitest)
just test-infra       # cd infra; npm test          (jest)
just dev-web        # cd web; npm run dev — UI-only local dev, no local harness
```

Full web gate (what CI runs): `npm ci && npx tsc -b --noEmit && npm run lint
&& npm test -- --run && npm run build`.
Full infra gate: `npm ci && npm test && npx tsc --noEmit && npx cdk synth
--all --quiet` → exactly 3 stacks (`<prefix>-harness`, `<prefix>-edge`,
`<prefix>-observability`).

## Hard-won facts (do not re-derive these)

- **`CfnHarness` is L1-only.** There is no L2 construct for
  `AWS::BedrockAgentCore::Harness` in `aws-cdk-lib` — no alpha package
  exists. `infra/lib/harness-stack.ts` IS the hand-rolled L2 (execution
  role + least-privilege IAM per the harness-security devguide's sample
  policy). Don't go looking for `Harness` in `@aws-cdk/aws-bedrockagentcore-alpha`
  or similar — it isn't there.
- **`HarnessTool.Type` is snake_case**, per the live CloudFormation schema
  (not the `agentCoreGateway`-style camelCase you might guess from the CDK
  property names): `remote_mcp`, `agentcore_browser`, `agentcore_gateway`,
  `inline_function`, `agentcore_code_interpreter`.
- **Built-in tool ARNs are optional and AWS-owned.** Live schema regex:
  `HarnessAgentCoreBrowserConfig.BrowserArn` and
  `HarnessAgentCoreCodeInterpreterConfig.CodeInterpreterArn` are both
  optional strings. Omit them (`config: { agentCoreBrowser: {} }`) to use
  the AWS-owned default resource; the explicit forms would be
  `arn:aws:bedrock-agentcore:<region>:aws:browser/aws.browser.v1` and
  `arn:aws:bedrock-agentcore:<region>:aws:code-interpreter/aws.codeinterpreter.v1`.
- **This kit's harness has no `tools` and no `memory` prop.** Omitting
  `memory` is not "no memory" — the harness falls back to its own default
  *managed* memory (persisted short-/long-term, per the harness overview).
  Omitting `tools` really does mean no tools beyond the model itself. See
  README's extension recipes before adding either back.
- **`InvokeHarness` callers need BOTH** `bedrock-agentcore:InvokeHarness`
  **and** `bedrock-agentcore:InvokeAgentRuntime` on the harness ARN — the
  harness runs on top of an AgentCore Runtime under the hood, and both
  permissions are checked. See `EdgeStack`'s `ProxyRole` policy.
- **`runtimeSessionId` must be ≥ 33 characters.** This kit has no auth (see
  below), so the proxy derives it as `anon:${clientUuid}` in
  `proxy/src/session.mjs` — `anon:` (5) + a 36-char UUID = 41 chars,
  comfortably over the minimum. The regex `^[A-Za-z0-9-]{16,64}$` on the
  client-supplied id still blocks injection characters (colons, slashes)
  even though there's no identity to protect.
- **No auth, by design.** There is no Cognito, no JWT verification, no
  `runtimeUserId` anywhere in this kit — see README's "No auth (by design)"
  section for the tradeoff and the parent-template pattern to restore it
  (Cognito + JWT-verifying proxy + `${sub}:${clientSessionId}` scoping
  lives in the `agentcore-template` repo this kit was carved from).
- **The frozen SSE contract** is `{"type": "delta"|"tool_use"|"done"|"error"}`
  — produced in `proxy/src/harness.mjs`'s `translateHarnessStream`, consumed
  in `web/src/chat/` (`sse.ts` parses frames, `reducer.ts` applies them,
  `useChat.ts` orchestrates retries). Do not change these four type strings
  without updating both sides.
- **The harness stream error union** — `runtimeClientError`,
  `internalServerException`, `validationException` (any key ending in
  `Exception`, plus the literal `runtimeClientError`) — all translate to a
  sanitized `error` SSE frame. **Never** let one of these fall through to a
  `done` frame; the real error message is logged server-side only
  (`console.error`), never sent to the client.
- **Verify-before-author rule.** Before adding or changing any `CfnHarness`
  property, tool config, or enum value, check the live schema rather than
  guessing from docs or memory:
  ```bash
  aws cloudformation describe-type --type RESOURCE \
    --type-name AWS::BedrockAgentCore::Harness --region us-east-1 \
    --query Schema --output text
  ```
  This is how the snake_case tool-type enum and the optional built-in-tool
  ARN fields above were confirmed — the CDK `.d.ts` comments and AWS docs
  prose are not always in sync with the actual registered schema.
- **IAM rules, mechanically enforced** by `infra/test/iam-guard.test.ts`
  across every stack: no `Action: "*"` and no service-level wildcard
  (`"svc:*"`); `Resource: "*"` is allowed only for the actions in that
  test's `STAR_RESOURCE_ALLOWED` set (X-Ray, `cloudwatch:PutMetricData`
  with a namespace condition, `ecr-public:GetAuthorizationToken`,
  `sts:GetServiceBearerToken`); no AWS managed policies on any role this
  app authors (CDK's own custom-resource framework roles are exempted by
  logical-id marker, not by author).
- **CDK collapses single-element IAM arrays to scalars** in the synthesized
  template — e.g. a policy statement with one `Action` serializes as
  `"Action": "sts:GetServiceBearerToken"`, not `["sts:GetServiceBearerToken"]`.
  Assertions in `infra/test/*.test.ts` match this; don't "fix" a test by
  wrapping an expected scalar in an array.
- **`infra/tsconfig.json` is CommonJS**, not ESM (`module`/`moduleResolution`
  are `commonjs`/`node`, not `NodeNext`) — the combination with
  `package.json`'s `"type": "commonjs"` is required for `cdk synth` to
  accept the codebase's import syntax under `exactOptionalPropertyTypes:
  true`. Two documented cast-through-`unknown` sites exist for upstream
  `aws-cdk-lib` type-strictness gaps under that flag: `EdgeStack`'s
  `webBucket as unknown as s3.IBucket` and `ObservabilityStack`'s
  `widgetRows as unknown as cloudwatch.IWidget[][]`. Follow that pattern
  (documented cast, not a type-check bypass) if you hit the same gap
  elsewhere.
- **Web lint is `oxlint`**, not ESLint — `web/.oxlintrc.json` configures it;
  `npm run lint` in `web/` runs `oxlint` directly.
- **Trust boundary**: `proxy/src/harness.mjs`'s `buildHarnessInput` is the
  *only* place the `InvokeHarness` payload is constructed, and it emits
  exactly `harnessArn` / `runtimeSessionId` / `messages` — never `model`,
  `skills`, `additionalParams`, or anything else a caller might try to
  smuggle through the request body. This matters more than it might look:
  per the harness-security devguide, `InvokeHarness` input is **fully
  trusted by the service** — the harness does not sanitize `model`
  overrides (`additionalParams`, `apiBase`, `modelId` can redirect
  inference to an arbitrary endpoint/region/role) or `skills` overrides
  (arbitrary Git/S3 sources). Preserve this if you add fields: route them
  through `buildHarnessInput`'s explicit parameter list, never spread the
  raw request body into the SDK call.

## File map

```
infra/
  bin/app.ts                 — wires the 3 stacks: harness → edge → observability
  lib/context.ts             — loadContext(): appName/stage/region/budgetUsd/modelId → Ctx
  lib/harness-stack.ts       — CfnHarness + its execution role (the whole "agent")
  lib/edge-stack.ts          — proxy Lambda (Function URL, RESPONSE_STREAM) + S3/CloudFront web hosting
  lib/observability-stack.ts — CloudWatch dashboard + budget alarm
  test/iam-guard.test.ts     — mechanical IAM policy guard across all 3 stacks
  test/*.test.ts             — per-stack CDK assertion tests

proxy/
  src/index.mjs     — Lambda entrypoint; awslambda.streamifyResponse shim (commits statusCode before first write)
  src/handler.mjs   — method/body gates (405/400) → InvokeHarness → stream translation
  src/harness.mjs   — buildHarnessInput (trust boundary) + translateHarnessStream (SSE contract)
  src/session.mjs   — scopeSessionId(): validates + prefixes the client session id (anon:<uuid>)
  test/*.test.mjs   — vitest suites for the above

web/
  src/App.tsx        — renders <Chat getToken={() => null} /> (no auth)
  src/main.tsx       — React root
  src/chat/Chat.tsx  — chat UI: message list, input, retry button
  src/chat/client.ts — streamChat(): POSTs to the proxy, feeds SSE frames to a parser
  src/chat/sse.ts    — raw SSE frame parser
  src/chat/reducer.ts— applies delta/tool_use/done/error frames to chat state
  src/chat/useChat.ts— orchestrates send/retry, owns the per-tab session id (crypto.randomUUID())
```

## Extension recipes (terser — see README for full snippets)

1. **Skills from Git**: `skills: [{ git: { url: "..." } }]` on the
   `CfnHarness` call — no redeploy of agent code.
2. **Built-in browser/code-interpreter tools**: add to `tools:` with empty
   configs (`{ agentCoreBrowser: {} }` / `{ agentCoreCodeInterpreter: {} }`)
   for AWS-owned defaults, plus the two devguide IAM statement blocks
   (`AgentCoreBrowserDefault`: `StartBrowserSession`, `StopBrowserSession`,
   `GetBrowserSession`, `ListBrowserSessions`, `UpdateBrowserStream`,
   `ConnectBrowserAutomationStream`, `ConnectBrowserLiveViewStream` on
   `browser/*`; `AgentCoreCodeInterpreterDefault`: `StartCodeInterpreterSession`,
   `StopCodeInterpreterSession`, `GetCodeInterpreterSession`,
   `ListCodeInterpreterSessions`, `InvokeCodeInterpreter` on
   `code-interpreter/*` — verbatim from the harness-security devguide's
   sample execution role policy) on `HarnessRole` — full snippet in README.
3. **Bring-your-own Memory**: add a `memory: { agentCoreMemoryConfiguration:
   { arn } }` prop plus a `MemoryDataPlane` IAM statement scoped to that ARN.
4. **Custom MCP tools via Gateway**: not built here — lift the
   `GatewayStack` + Cognito m2m client + AgentCore Identity OAuth2
   credential provider pattern from the parent `agentcore-template` repo.
5. **Per-invocation overrides**: extend `buildHarnessInput` in
   `proxy/src/harness.mjs` to forward a new field explicitly (never spread
   the raw request body — see the trust-boundary fact above).
