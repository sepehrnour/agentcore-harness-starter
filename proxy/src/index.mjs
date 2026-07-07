import { BedrockAgentCoreClient } from "@aws-sdk/client-bedrock-agentcore";
import { createHandler } from "./handler.mjs";

const client = new BedrockAgentCoreClient({});
const handle = createHandler({ client, env: process.env });

// awslambda.* globals exist only inside the Lambda Node runtime.
// A raw responseStream ignores `statusCode` property assignment — the status
// must be committed via HttpResponseStream.from() BEFORE the first write, or
// error responses would stream back as 200s. This shim defers committing
// until the handler's first write so handler.mjs can keep its simple contract.
export const handler = awslambda.streamifyResponse(async (event, responseStream) => {
  let inner = null;
  const shim = {
    statusCode: 200,
    contentType: "application/octet-stream",
    setContentType(ct) { this.contentType = ct; },
    write(chunk) {
      if (!inner) {
        inner = awslambda.HttpResponseStream.from(responseStream, {
          statusCode: this.statusCode,
          headers: { "Content-Type": this.contentType },
        });
      }
      inner.write(chunk);
    },
    end() {
      if (!inner) this.write("");
      inner.end();
    },
  };
  await handle(event, shim);
});
