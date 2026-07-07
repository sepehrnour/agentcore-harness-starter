// Mechanical enforcement of the "strict IAM" constraint across EVERY stack:
// - no IAM statement may use Action "*"
// - Resource "*" only for the documented exception actions
// - no AWS managed policies on roles we author (CDK custom-resource
//   framework roles are exempted by construct-path prefix)
import * as cdk from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import * as fs from "fs";
import * as path from "path";
import { HarnessStack } from "../lib/harness-stack";
import { EdgeStack } from "../lib/edge-stack";
import { ObservabilityStack } from "../lib/observability-stack";
import { Ctx } from "../lib/context";

const STAR_RESOURCE_ALLOWED = new Set([
  "xray:PutTraceSegments",
  "xray:PutTelemetryRecords",
  "xray:GetSamplingRules",
  "xray:GetSamplingTargets",
  "cloudwatch:PutMetricData",
  // Harness-security devguide sample execution role policy: the harness
  // pulls its app container from ECR Public per session and there is no
  // resource-level scoping for either action (see HarnessStack's
  // EcrPublicTokenAccess / StsForEcrPublicPull statements).
  "ecr-public:GetAuthorizationToken",
  "sts:GetServiceBearerToken",
]);
// Logical ids of CDK's own custom-resource framework roles/policies (not
// authored by this app) are exempt from the guard. Verified against the
// actual synthesized logical ids in EdgeStack (the only stack using
// autoDeleteObjects + BucketDeployment):
//   CustomS3AutoDeleteObjectsCustomResourceProviderRole<hash>
//   CustomCDKBucketDeployment8693BB64968944B69AAFB0CC9EB8756C<hash>Role
// ("Custom::" is a resource *Type* prefix, e.g. "Custom::CDKBucketDeployment";
// it never appears inside a logical id, since logical ids are alphanumeric
// with no colons, so it is intentionally omitted here — the markers below are
// the ones that actually match.)
const FRAMEWORK_ROLE_MARKERS = ["CDKBucketDeployment", "AutoDelete", "LogRetention"];

const ctx: Ctx = { appName: "acchat", stage: "dev", region: "us-east-1", budgetUsd: 50, modelId: "us.anthropic.claude-sonnet-5", prefix: "acchat-dev", prefixUnderscore: "acchat_dev" };

function allTemplates(): Template[] {
  const webDist = path.join(__dirname, "..", "..", "web", "dist");
  fs.mkdirSync(webDist, { recursive: true });
  if (!fs.existsSync(path.join(webDist, "index.html"))) fs.writeFileSync(path.join(webDist, "index.html"), "<html>stub</html>");

  const app = new cdk.App();
  const env = { account: "111111111111", region: "us-east-1" };
  const harness = new HarnessStack(app, "harness", { env, ctx });
  const edge = new EdgeStack(app, "edge", { env, ctx, harnessArn: harness.harnessArn });
  const obs = new ObservabilityStack(app, "obs", { env, ctx });

  return [harness, edge, obs].map((s) => Template.fromStack(s));
}

function statementsOf(policyResource: any): any[] {
  const doc = policyResource.Properties?.PolicyDocument;
  const stmts = doc?.Statement ?? [];
  return Array.isArray(stmts) ? stmts : [stmts];
}

test("no wildcard actions; Resource:* only for allowlisted actions", () => {
  for (const template of allTemplates()) {
    const policies = {
      ...template.findResources("AWS::IAM::Policy"),
      ...template.findResources("AWS::IAM::ManagedPolicy"),
    };
    for (const [logicalId, res] of Object.entries(policies)) {
      if (FRAMEWORK_ROLE_MARKERS.some((m) => logicalId.includes(m))) continue;
      for (const stmt of statementsOf(res as any)) {
        const actions = ([] as string[]).concat(stmt.Action ?? []);
        for (const action of actions) {
          // Bare "*" and service-level wildcards (e.g. "bedrock-agentcore:*")
          // are both forbidden — only fully-qualified actions are allowed.
          expect(action).not.toMatch(/^\*$/);
          expect(action).not.toMatch(/:\*$/);
        }
        const resources = ([] as any[]).concat(stmt.Resource ?? []);
        if (resources.includes("*")) {
          for (const action of actions) {
            expect(STAR_RESOURCE_ALLOWED.has(action)).toBe(true);
          }
          // Guard the invariant behind the allowlist entry, not just the
          // entry itself: PutMetricData with Resource:* must always be
          // namespace-scoped via a condition, or it is a silent bypass.
          if (actions.includes("cloudwatch:PutMetricData")) {
            const namespaceCondition = stmt.Condition?.StringEquals?.["cloudwatch:namespace"];
            expect(namespaceCondition).toBeDefined();
          }
        }
      }
    }
  }
});

test("no AWS managed policies on authored roles", () => {
  for (const template of allTemplates()) {
    const roles = template.findResources("AWS::IAM::Role");
    for (const [logicalId, res] of Object.entries(roles)) {
      if (FRAMEWORK_ROLE_MARKERS.some((m) => logicalId.includes(m))) continue;
      const managed = (res as any).Properties?.ManagedPolicyArns ?? [];
      expect(managed).toHaveLength(0);
    }
  }
});
