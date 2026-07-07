import * as cdk from "aws-cdk-lib";
import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwactions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import { Construct } from "constructs";
import { Ctx } from "./context";

export interface ObservabilityStackProps extends cdk.StackProps {
  ctx: Ctx;
}

export class ObservabilityStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ObservabilityStackProps) {
    super(scope, id, props);
    const { ctx } = props;

    // Namespace verified against the AWS docs (not the brief's lowercase
    // guess): the AgentCore gateway metrics page
    // (observability-gateway-metrics.html) gives a literal
    // `aws cloudwatch put-metric-alarm --namespace "AWS/Bedrock-AgentCore"
    // --metric-name "SystemErrors"` example, and the identity metrics page
    // independently states "these metrics are emitted in the
    // AWS/Bedrock-AgentCore namespace". Runtime metrics are the same
    // service surface, so the same namespace applies. (One console guide,
    // view-observability-data-cloudwatch.html, casually says "browse to
    // the bedrock-agentcore namespace" lowercase with no AWS/ prefix --
    // that's the odd one out and is treated as informal phrasing, not a
    // literal namespace string.)
    //
    // Metric names Invocations / Throttles / SystemErrors / Latency are
    // confirmed verbatim by the same gateway-metrics doc (runtime and
    // gateway share the metric vocabulary; observability-runtime-metrics.html
    // lists the same four plus UserErrors/TotalErrors/SessionCount under
    // AgentCore Runtime). InputTokens / OutputTokens could NOT be confirmed
    // anywhere in the AgentCore CloudWatch metrics docs -- token usage shows
    // up in the console's GenAI Observability dashboard as span-derived "FM
    // token usage", not as a listed raw CloudWatch metric in this namespace.
    // Per the task brief, these are dashboard refs only (wrong name = empty
    // widget, not a test failure), so the names are kept as documented
    // placeholders pending confirmation.
    const metric = (metricName: string, statistic = "Sum") =>
      new cloudwatch.Metric({
        namespace: "AWS/Bedrock-AgentCore",
        metricName,
        statistic,
        period: cdk.Duration.minutes(5),
      });

    // Spec metric set: invocations, latency percentiles, error rate,
    // throttles, token usage.
    const invocations = metric("Invocations");
    const errors = metric("SystemErrors");
    const latencyP99 = metric("Latency", "p99");
    const throttles = metric("Throttles");
    const inputTokens = metric("InputTokens");
    const outputTokens = metric("OutputTokens");

    // GraphWidget's `warnings` getter is typed `string[] | undefined`, which
    // under this project's `exactOptionalPropertyTypes: true` doesn't
    // structurally satisfy IWidget's `warnings?: string[]` (same upstream
    // aws-cdk-lib type-strictness gap noted in edge-stack.ts for IBucket;
    // GraphWidget does implement IWidget at runtime). Cast through unknown.
    const widgetRows = [
      [
        new cloudwatch.GraphWidget({ title: "Invocations", left: [invocations] }),
        new cloudwatch.GraphWidget({ title: "Errors", left: [errors] }),
        new cloudwatch.GraphWidget({ title: "Latency p99", left: [latencyP99] }),
      ],
      [
        new cloudwatch.GraphWidget({ title: "Throttles", left: [throttles] }),
        new cloudwatch.GraphWidget({ title: "Token usage", left: [inputTokens, outputTokens] }),
      ],
    ] as unknown as cloudwatch.IWidget[][];

    new cloudwatch.Dashboard(this, "Dashboard", {
      dashboardName: `${ctx.prefix}-agent`,
      widgets: widgetRows,
    });

    const errorAlarm = new cloudwatch.Alarm(this, "ErrorRateAlarm", {
      alarmName: `${ctx.prefix}-error-rate`,
      metric: errors,
      threshold: 5,
      evaluationPeriods: 3,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    const latencyAlarm = new cloudwatch.Alarm(this, "LatencyAlarm", {
      alarmName: `${ctx.prefix}-latency-p99`,
      metric: latencyP99,
      threshold: 15000,
      evaluationPeriods: 3,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    // Spec: alarm actions are prod-gated; the budget notifies in any stage
    // (the cost guard matters most in dev/learning accounts).
    if (ctx.alarmEmail && ctx.stage === "prod") {
      const topic = new sns.Topic(this, "AlarmTopic", {
        topicName: `${ctx.prefix}-alarms`,
      });
      topic.addSubscription(new subs.EmailSubscription(ctx.alarmEmail));
      errorAlarm.addAlarmAction(new cwactions.SnsAction(topic));
      latencyAlarm.addAlarmAction(new cwactions.SnsAction(topic));
    }

    new budgets.CfnBudget(this, "MonthlyBudget", {
      budget: {
        budgetName: `${ctx.prefix}-monthly`,
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: ctx.budgetUsd, unit: "USD" },
      },
      notificationsWithSubscribers: ctx.alarmEmail
        ? [
            {
              notification: {
                notificationType: "ACTUAL",
                comparisonOperator: "GREATER_THAN",
                threshold: 80,
                thresholdType: "PERCENTAGE",
              },
              subscribers: [{ subscriptionType: "EMAIL", address: ctx.alarmEmail }],
            },
          ]
        : [],
    });
  }
}
