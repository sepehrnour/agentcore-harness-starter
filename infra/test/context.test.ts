import * as cdk from "aws-cdk-lib";
import { loadContext } from "../lib/context";

test("defaults come from cdk.json shape", () => {
  const app = new cdk.App({ context: { appName: "acchat", stage: "dev", region: "us-east-1", budgetUsd: 50 } });
  const ctx = loadContext(app);
  expect(ctx.prefix).toBe("acchat-dev");
  expect(ctx.prefixUnderscore).toBe("acchat_dev");
  expect(ctx.region).toBe("us-east-1");
  expect(ctx.budgetUsd).toBe(50);
  expect(ctx.modelId).toContain("anthropic");
});

test("stage override changes prefix", () => {
  const app = new cdk.App({ context: { appName: "acchat", stage: "prod", region: "us-east-1", budgetUsd: 50 } });
  expect(loadContext(app).prefix).toBe("acchat-prod");
});
