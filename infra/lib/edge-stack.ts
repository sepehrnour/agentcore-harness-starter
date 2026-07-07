import * as cdk from "aws-cdk-lib";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as path from "path";
import { Construct } from "constructs";
import { Ctx } from "./context";

export interface EdgeStackProps extends cdk.StackProps {
  ctx: Ctx;
  harnessArn: string;
}

export class EdgeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: EdgeStackProps) {
    super(scope, id, props);
    const { ctx } = props;

    const proxyRole = new iam.Role(this, "ProxyRole", {
      roleName: `${ctx.prefix}-proxy`,
      assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
    });
    const logGroup = new logs.LogGroup(this, "ProxyLogs", {
      logGroupName: `/aws/lambda/${ctx.prefix}-proxy`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    proxyRole.addToPolicy(new iam.PolicyStatement({
      actions: ["logs:CreateLogStream", "logs:PutLogEvents"],
      resources: [logGroup.logGroupArn, `${logGroup.logGroupArn}:*`],
    }));

    // Dual-permission model (harness-security devguide, verbatim): calling
    // InvokeHarness requires both InvokeHarness and InvokeAgentRuntime
    // permissions on the harness ARN.
    proxyRole.addToPolicy(new iam.PolicyStatement({
      actions: ["bedrock-agentcore:InvokeHarness", "bedrock-agentcore:InvokeAgentRuntime"],
      resources: [props.harnessArn],
    }));

    const proxyFn = new lambda.Function(this, "Proxy", {
      functionName: `${ctx.prefix}-proxy`,
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: "src/index.handler",
      code: lambda.Code.fromAsset(path.join(__dirname, "..", "..", "proxy"), {
        exclude: ["test", "node_modules/.bin"],
      }),
      role: proxyRole,
      logGroup,
      timeout: cdk.Duration.minutes(5),
      memorySize: 256,
      environment: {
        HARNESS_ARN: props.harnessArn,
      },
    });

    const fnUrl = proxyFn.addFunctionUrl({
      // No auth by design (see README's "No auth (by design)" section): this
      // is a hackathon-grade open demo endpoint, not a production posture.
      authType: lambda.FunctionUrlAuthType.NONE,
      invokeMode: lambda.InvokeMode.RESPONSE_STREAM,
      cors: {
        // Demo-grade: wide open so the deployed web UI works from any origin
        // with zero post-deploy config. Tighten to your CloudFront URL
        // before using this for anything beyond a hackathon demo.
        allowedOrigins: ["*"],
        allowedMethods: [lambda.HttpMethod.POST],
        allowedHeaders: ["content-type"],
      },
    });

    const webBucket = new s3.Bucket(this, "WebBucket", {
      bucketName: `${ctx.prefix}-web-${cdk.Aws.ACCOUNT_ID}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy:
        ctx.stage === "prod" ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: ctx.stage !== "prod",
    });

    // Bucket's `isWebsite` is a getter typed `boolean | undefined`, which
    // under this project's `exactOptionalPropertyTypes: true` doesn't
    // structurally satisfy IBucket's `isWebsite?: boolean` (upstream
    // aws-cdk-lib type strictness gap, not a real runtime mismatch —
    // Bucket does implement IBucket). Cast through unknown at the two
    // call sites that declare an `IBucket` parameter.
    const webBucketRef = webBucket as unknown as s3.IBucket;

    const distribution = new cloudfront.Distribution(this, "Web", {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(webBucketRef),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      defaultRootObject: "index.html",
    });

    // Built web assets ship with `cdk deploy` (spec: one-command deploy).
    // Requires web/dist to exist at synth: `cd web; npm run build` first.
    new s3deploy.BucketDeployment(this, "WebDeploy", {
      sources: [s3deploy.Source.asset(path.join(__dirname, "..", "..", "web", "dist"))],
      destinationBucket: webBucketRef,
      distribution,
      distributionPaths: ["/*"],
    });

    new cdk.CfnOutput(this, "ProxyUrl", { value: fnUrl.url });
    new cdk.CfnOutput(this, "WebUrl", { value: `https://${distribution.distributionDomainName}` });
  }
}
