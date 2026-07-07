import * as cdk from "aws-cdk-lib";
import { loadContext } from "../lib/context";
import { HarnessStack } from "../lib/harness-stack";
import { EdgeStack } from "../lib/edge-stack";
import { ObservabilityStack } from "../lib/observability-stack";

const app = new cdk.App();
const ctx = loadContext(app);
const env = { region: ctx.region };

// Three stacks, no variant switch: harness (the managed agent loop), edge
// (streaming proxy + web hosting), observability (dashboard + budget alarm).
// No auth stack — see README's "No auth (by design)" section.
const harness = new HarnessStack(app, `${ctx.prefix}-harness`, { env, ctx });

new EdgeStack(app, `${ctx.prefix}-edge`, {
  env, ctx,
  harnessArn: harness.harnessArn,
});

new ObservabilityStack(app, `${ctx.prefix}-observability`, { env, ctx });
