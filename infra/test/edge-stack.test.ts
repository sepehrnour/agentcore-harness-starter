import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import * as fs from "fs";
import * as path from "path";
import { EdgeStack } from "../lib/edge-stack";
import { Ctx } from "../lib/context";

// BucketDeployment sources web/dist at synth; fabricate a stub for tests.
const webDist = path.join(__dirname, "..", "..", "web", "dist");
fs.mkdirSync(webDist, { recursive: true });
if (!fs.existsSync(path.join(webDist, "index.html"))) {
  fs.writeFileSync(path.join(webDist, "index.html"), "<html>stub</html>");
}

const ctx: Ctx = { appName: "acchat", stage: "dev", region: "us-east-1", budgetUsd: 50, modelId: "us.anthropic.claude-sonnet-5", prefix: "acchat-dev", prefixUnderscore: "acchat_dev" };
const HARNESS_ARN = "arn:aws:bedrock-agentcore:us-east-1:111111111111:harness/h-123";

function synth() {
  const app = new cdk.App();
  const stack = new EdgeStack(app, "edge", {
    env: { account: "111111111111", region: "us-east-1" }, ctx,
    harnessArn: HARNESS_ARN,
  });
  return Template.fromStack(stack);
}

test("function url streams and has no in-service auth (no auth by design)", () => {
  const template = synth();
  template.hasResourceProperties("AWS::Lambda::Url", Match.objectLike({
    InvokeMode: "RESPONSE_STREAM",
    AuthType: "NONE",
    Cors: Match.objectLike({ AllowOrigins: ["*"] }),
  }));
});

test("proxy role has dual invoke permissions on the harness arn only", () => {
  const template = synth();
  template.hasResourceProperties("AWS::IAM::Policy", Match.objectLike({
    PolicyDocument: Match.objectLike({
      Statement: Match.arrayWith([
        Match.objectLike({
          Action: ["bedrock-agentcore:InvokeHarness", "bedrock-agentcore:InvokeAgentRuntime"],
          Resource: HARNESS_ARN,
        }),
      ]),
    }),
  }));
});

test("proxy env carries only HARNESS_ARN", () => {
  const template = synth();
  template.hasResourceProperties("AWS::Lambda::Function", Match.objectLike({
    Environment: Match.objectLike({
      Variables: { HARNESS_ARN: HARNESS_ARN },
    }),
  }));
});

test("web bucket is private behind cloudfront", () => {
  const template = synth();
  template.hasResourceProperties("AWS::S3::Bucket", Match.objectLike({
    PublicAccessBlockConfiguration: Match.objectLike({ BlockPublicAcls: true }),
  }));
  template.resourceCountIs("AWS::CloudFront::Distribution", 1);
});

test("built web assets deploy to the bucket via CDK (one-command deploy)", () => {
  const template = synth();
  template.resourceCountIs("Custom::CDKBucketDeployment", 1);
});
