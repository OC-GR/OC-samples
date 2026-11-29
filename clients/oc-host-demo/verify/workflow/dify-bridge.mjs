import { createServer } from "node:http";
import { Readable, pipeline } from "node:stream";

const target = new URL(process.env.OCD_DIFY_WORKFLOW_API_BASE ?? "https://api.dify.ai/v1");
if (target.origin !== "https://api.dify.ai" || !/^\/v1\/?$/.test(target.pathname) ||
    target.username || target.password || target.search || target.hash) {
  throw new Error("Expected the authorized Dify Cloud API base");
}
const port = Number(process.env.OCD_DIFY_WORKFLOW_BRIDGE_PORT ?? 18894);
const id = "[a-f0-9-]{36}";
const run = /^\/workflows\/run$/;
const lookup = new RegExp(`^/workflows/run/${id}$`);
const stop = new RegExp(`^/workflows/tasks/${id}/stop$`);

function projectResult(line) {
  if (!line.startsWith("data:")) return line;
  const event = JSON.parse(line.slice(5));
  if (event.event !== "workflow_finished") return line;
  const result = event.data?.outputs?.result;
  if (event.data?.status === "succeeded" && result?.schema_version === "oc.test.v1" &&
      result.side_effects === false && typeof result.summary === "string" && result.summary.trim()) {
    event.data.outputs.result = result.summary;
  }
  console.log(JSON.stringify({ event: event.event, workflowRunId: event.workflow_run_id,
    status: event.data?.status, projected: typeof event.data?.outputs?.result === "string" }));
  return "data: " + JSON.stringify(event);
}

async function* projectStream(stream) {
  const decoder = new TextDecoder();
  let pending = "";
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true });
    // Dify emits one JSON data line per SSE event. Preserve other fields and event ordering.
    const lines = pending.split("\n");
    pending = lines.pop();
    for (const line of lines) yield projectResult(line.trimEnd()) + "\n";
  }
  pending += decoder.decode();
  if (pending) yield projectResult(pending.trimEnd());
}

createServer(async (request, response) => {
  const { url, method, headers } = request;
  if (!(method === "POST" && (run.test(url) || stop.test(url)) || method === "GET" && lookup.test(url))) {
    response.writeHead(404).end();
    return;
  }
  if (!headers.authorization?.startsWith("Bearer ")) {
    response.writeHead(401).end();
    return;
  }
  const isRun = run.test(url);
  try {
    const upstream = await fetch(target.origin + "/v1" + url, {
      method, redirect: "error", signal: AbortSignal.timeout(60_000),
      headers: { authorization: headers.authorization, "content-type": "application/json",
        accept: isRun ? "text/event-stream" : "application/json" },
      ...(method === "POST" && { body: Readable.toWeb(request), duplex: "half" }),
    });
    console.log(JSON.stringify({ method, path: url, status: upstream.status }));
    const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
    response.writeHead(upstream.status, { "content-type": contentType, "cache-control": "no-store" });
    if (!upstream.body) return response.end();
    const body = isRun && upstream.ok && contentType.includes("text/event-stream")
      ? Readable.from(projectStream(upstream.body)) : Readable.fromWeb(upstream.body);
    pipeline(body, response, () => {});
  } catch {
    if (response.headersSent) response.destroy();
    else response.writeHead(502).end();
  }
}).listen(port, "127.0.0.1");
