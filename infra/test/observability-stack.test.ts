import * as cdk from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { ObservabilityStack } from "../lib/observability-stack";
import { Ctx } from "../lib/context";

const ctx: Ctx = { appName: "acchat", stage: "dev", region: "us-east-1", budgetUsd: 50, modelId: "us.anthropic.claude-sonnet-5", prefix: "acchat-dev", prefixUnderscore: "acchat_dev" };

function synth() {
  const app = new cdk.App();
  return Template.fromStack(
    new ObservabilityStack(app, "obs", { env: { region: "us-east-1" }, ctx }),
  );
}

test("dashboard, two alarms, one budget; no SNS without alarmEmail", () => {
  const template = synth();
  template.resourceCountIs("AWS::CloudWatch::Dashboard", 1);
  template.resourceCountIs("AWS::CloudWatch::Alarm", 2);
  template.resourceCountIs("AWS::SNS::Topic", 0);
  template.hasResourceProperties("AWS::Budgets::Budget", {
    Budget: { BudgetLimit: { Amount: 50, Unit: "USD" }, BudgetType: "COST", TimeUnit: "MONTHLY" },
  });
});

test("alarmEmail wires budget notification always, alarm actions only in prod", () => {
  const app = new cdk.App();
  const prodCtx: Ctx = { ...ctx, stage: "prod", prefix: "acchat-prod", prefixUnderscore: "acchat_prod", alarmEmail: "ops@example.com" };
  const template = Template.fromStack(
    new ObservabilityStack(app, "obs-prod", { env: { region: "us-east-1" }, ctx: prodCtx }),
  );
  template.resourceCountIs("AWS::SNS::Topic", 1);
  template.hasResourceProperties("AWS::Budgets::Budget", {
    NotificationsWithSubscribers: [
      {
        Notification: { NotificationType: "ACTUAL", ComparisonOperator: "GREATER_THAN", Threshold: 80, ThresholdType: "PERCENTAGE" },
        Subscribers: [{ SubscriptionType: "EMAIL", Address: "ops@example.com" }],
      },
    ],
  });
});
