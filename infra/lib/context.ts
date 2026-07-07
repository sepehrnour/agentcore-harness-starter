import * as cdk from "aws-cdk-lib";

export interface Ctx {
  appName: string;
  stage: string;
  region: string;
  budgetUsd: number;
  modelId: string;
  alarmEmail?: string;
  prefix: string;
  prefixUnderscore: string;
}

export function loadContext(app: cdk.App): Ctx {
  const appName = app.node.tryGetContext("appName") ?? "acchat";
  const stage = app.node.tryGetContext("stage") ?? "dev";
  const region = app.node.tryGetContext("region") ?? "us-east-1";
  const budgetUsd = Number(app.node.tryGetContext("budgetUsd") ?? 50);
  // Single pinned model id (spec: "pinned in config, not hardcoded") —
  // settings.py's DEFAULT_MODEL_ID is only the local-dev fallback.
  const modelId =
    app.node.tryGetContext("modelId") ?? "us.anthropic.claude-sonnet-5";
  return {
    appName,
    stage,
    region,
    budgetUsd,
    modelId,
    alarmEmail: app.node.tryGetContext("alarmEmail"),
    prefix: `${appName}-${stage}`,
    prefixUnderscore: `${appName}_${stage}`,
  };
}
