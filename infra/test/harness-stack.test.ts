import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { HarnessStack } from "../lib/harness-stack";
import { Ctx } from "../lib/context";

const ctx: Ctx = { appName: "acchat", stage: "dev", region: "us-east-1", budgetUsd: 50, modelId: "us.anthropic.claude-sonnet-5", prefix: "acchat-dev", prefixUnderscore: "acchat_dev" };

function synth() {
  const app = new cdk.App();
  const stack = new HarnessStack(app, "harness", {
    env: { account: "111111111111", region: "us-east-1" }, ctx,
  });
  return Template.fromStack(stack);
}

test("harness declares model and prompt, with no tools and no memory prop (default managed memory)", () => {
  const template = synth();
  template.hasResourceProperties("AWS::BedrockAgentCore::Harness", Match.objectLike({
    Model: Match.objectLike({ BedrockModelConfig: Match.objectLike({ ModelId: Match.stringLikeRegexp("anthropic") }) }),
    SystemPrompt: Match.arrayWith([Match.objectLike({ Text: Match.anyValue() })]),
  }));
  const harnesses = template.findResources("AWS::BedrockAgentCore::Harness");
  const [, resource] = Object.entries(harnesses)[0]!;
  expect((resource as any).Properties.Memory).toBeUndefined();
  expect((resource as any).Properties.Tools).toBeUndefined();
});

test("execution role: trust condition + anthropic-scoped model invoke", () => {
  const template = synth();
  template.hasResourceProperties("AWS::IAM::Role", Match.objectLike({
    AssumeRolePolicyDocument: Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({
          Principal: { Service: "bedrock-agentcore.amazonaws.com" },
          Condition: Match.objectLike({
            StringEquals: Match.anyValue(),
            ArnLike: Match.anyValue(),
          }),
        }),
      ]),
    }),
  }));
  template.hasResourceProperties("AWS::IAM::Policy", Match.objectLike({
    PolicyDocument: Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({
          Action: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
          Resource: Match.arrayWith([Match.stringLikeRegexp("foundation-model/anthropic")]),
        }),
      ]),
    }),
  }));
});

test("ecr-public and sts bearer-token statements exist with Resource *", () => {
  const template = synth();
  template.hasResourceProperties("AWS::IAM::Policy", Match.objectLike({
    PolicyDocument: Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({ Action: "ecr-public:GetAuthorizationToken", Resource: "*" }),
      ]),
    }),
  }));
  template.hasResourceProperties("AWS::IAM::Policy", Match.objectLike({
    PolicyDocument: Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({ Action: "sts:GetServiceBearerToken", Resource: "*" }),
      ]),
    }),
  }));
});

test("no gateway or memory IAM statements remain (lean, tool-less harness)", () => {
  const template = synth();
  const policies = template.findResources("AWS::IAM::Policy");
  const allActions = Object.values(policies).flatMap((res: any) =>
    ([] as any[]).concat(res.Properties?.PolicyDocument?.Statement ?? []).flatMap((s) => ([] as string[]).concat(s.Action ?? [])),
  );
  expect(allActions).not.toContain("bedrock-agentcore:CreateEvent");
  expect(allActions).not.toContain("bedrock-agentcore:GetResourceOauth2Token");
});
