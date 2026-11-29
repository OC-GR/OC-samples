import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const runs = new Map();
const tasks = new Map();
const token = process.env.OCD_SYNTHETIC_WORKFLOW_TOKEN ?? "oc-demo-workflow-fixture";
const port = Number(process.env.DEMO_WORKFLOW_PROVIDER_PORT ?? 18866);
function json(res, status, body) {
  res.writeHead(status, {"Content-Type":"application/json"}).end(JSON.stringify(body));
}

createServer(async (req, res) => {
  if (req.headers.authorization !== "Bearer " + token) return json(res,401,{error:"unauthorized"});
  if (req.method === "GET") {
    const match = req.url.match(/^\/workflows\/run\/([^/]+)$/);
    const run = runs.get(match?.[1]);
    return run ? json(res,200,{id:run.id,status:run.status}) : json(res,404,{error:"unknown_run"});
  }
  if (req.method !== "POST") return json(res,405,{error:"invalid_method"});
  let raw = "";
  for await (const chunk of req) raw += chunk;
  let body;
  try { body = JSON.parse(raw); }
  catch { return json(res,400,{error:"invalid_json"}); }
  if (req.url === "/workflows/run" && body.response_mode === "streaming") {
    const run = { id:randomUUID(), task:randomUUID(), user:body.user, status:"running",
      uncertain:JSON.stringify(body.inputs).includes("uncertain") };
    runs.set(run.id,run);
    tasks.set(run.task,run);
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    const frame = (event,data) => "data: " + JSON.stringify({
      event,workflow_run_id:run.id,task_id:run.task,...(data && {data}),
    }) + "\n\n";
    res.write(frame("workflow_started"));
    let ticks = 0;
    run.timer = setInterval(() => {
      if (++ticks < 30 && run.status === "running") {
        if (!res.destroyed) res.write(frame("ping"));
        return;
      }
      if (run.status === "running") run.status = "succeeded";
      clearInterval(run.timer);
      if (!res.destroyed) res.end(frame("workflow_finished", {
        id:run.id,status:run.status,outputs:{result:"Synthetic workflow completed"},
      }));
    }, 500);
    return;
  }
  const match = req.url.match(/^\/workflows\/tasks\/([^/]+)\/stop$/);
  const run = tasks.get(match?.[1]);
  if (!run || run.user !== body.user || run.status !== "running") return json(res,404,{error:"unknown_task"});
  if (run.uncertain) return json(res,502,{error:"synthetic_stop_unconfirmed"});
  run.status = "stopped";
  return json(res,200,{result:"success"});
}).listen(port,"127.0.0.1");
