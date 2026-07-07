import * as cdk from "aws-cdk-lib";
import * as bedrockagentcore from "aws-cdk-lib/aws-bedrockagentcore";
import * as iam from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import { Ctx } from "./context";

export interface HarnessStackProps extends cdk.StackProps {
  ctx: Ctx;
}

const SYSTEM_PROMPT =
  "You are a helpful, concise assistant. Use your tools when they help. " +
  "If a tool fails, explain what happened instead of retrying forever.";

export class HarnessStack extends cdk.Stack {
  readonly harnessArn: string;

  constructor(scope: Construct, id: string, props: HarnessStackProps) {
    super(scope, id, props);
    const { ctx } = props;
    const harnessName = `${ctx.prefixUnderscore}_harness`;

    const role = new iam.Role(this, "HarnessRole", {
      roleName: `${ctx.prefix}-harness-exec`,
      assumedBy: new iam.ServicePrincipal("bedrock-agentcore.amazonaws.com", {
        conditions: {
          StringEquals: { "aws:SourceAccount": cdk.Aws.ACCOUNT_ID },
          ArnLike: {
            "aws:SourceArn": `arn:aws:bedrock-agentcore:${ctx.region}:${cdk.Aws.ACCOUNT_ID}:*`,
          },
        },
      }),
    });
    // Statements per the harness-security devguide sample execution role
    // policy, scoped down to exactly what this lean (no tools, no
    // customer-owned Memory) harness needs.
    role.addToPolicy(new iam.PolicyStatement({
      sid: "InvokeConfiguredModel",
      actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      resources: [
        "arn:aws:bedrock:*::foundation-model/anthropic.*",
        `arn:aws:bedrock:${ctx.region}:${cdk.Aws.ACCOUNT_ID}:inference-profile/*.anthropic.*`,
      ],
    }));
    // Harness pulls its app container from ECR Public each session (devguide:
    // harness-security "Sample execution role policy") — no resource scoping exists.
    role.addToPolicy(new iam.PolicyStatement({
      sid: "EcrPublicTokenAccess",
      actions: ["ecr-public:GetAuthorizationToken"],
      resources: ["*"],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      sid: "StsForEcrPublicPull",
      actions: ["sts:GetServiceBearerToken"],
      resources: ["*"],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      sid: "Tracing",
      actions: ["xray:PutTraceSegments", "xray:PutTelemetryRecords", "xray:GetSamplingRules", "xray:GetSamplingTargets"],
      resources: ["*"], // X-Ray does not support resource-level scoping
    }));
    role.addToPolicy(new iam.PolicyStatement({
      sid: "RuntimeLogs",
      actions: ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"],
      resources: [
        `arn:aws:logs:${ctx.region}:${cdk.Aws.ACCOUNT_ID}:log-group:/aws/bedrock-agentcore/*`,
        `arn:aws:logs:${ctx.region}:${cdk.Aws.ACCOUNT_ID}:log-group:/aws/bedrock-agentcore/*:*`,
      ],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      sid: "DescribeLogGroups",
      actions: ["logs:DescribeLogGroups"],
      resources: [`arn:aws:logs:${ctx.region}:${cdk.Aws.ACCOUNT_ID}:log-group:*`],
    }));
    // Doc-sanctioned custom-metrics namespace (devguide sample policy, verbatim).
    role.addToPolicy(new iam.PolicyStatement({
      sid: "Metrics",
      actions: ["cloudwatch:PutMetricData"],
      resources: ["*"],
      conditions: { StringEquals: { "cloudwatch:namespace": "bedrock-agentcore" } },
    }));
    role.addToPolicy(new iam.PolicyStatement({
      sid: "WorkloadIdentity",
      actions: ["bedrock-agentcore:GetWorkloadAccessToken", "bedrock-agentcore:GetWorkloadAccessTokenForJWT"],
      resources: [
        `arn:aws:bedrock-agentcore:${ctx.region}:${cdk.Aws.ACCOUNT_ID}:workload-identity-directory/default`,
        `arn:aws:bedrock-agentcore:${ctx.region}:${cdk.Aws.ACCOUNT_ID}:workload-identity-directory/default/workload-identity/harness_${harnessName}-*`,
      ],
    }));

    // No `tools` and no `memory` prop below: omitting Memory means the
    // harness uses its default managed memory (short- and long-term,
    // persisted across sessions) — see the README's "What the harness gives
    // you by default" section. To bring your own AgentCore Memory or wire up
    // tools (built-in browser/code-interpreter, Gateway, skills), see the
    // extension recipes in README.md.
    const harness = new bedrockagentcore.CfnHarness(this, "Harness", {
      harnessName,
      executionRoleArn: role.roleArn,
      model: { bedrockModelConfig: { modelId: ctx.modelId } },
      systemPrompt: [{ text: SYSTEM_PROMPT }],
      maxIterations: 15,
      timeoutSeconds: 300,
    });
    harness.node.addDependency(role);

    this.harnessArn = harness.attrArn;
    new cdk.CfnOutput(this, "HarnessArn", { value: this.harnessArn });
  }
}
