import { bffPath, bffWriteHeaders } from "./bff-requests.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { reportPath } from "./report-path.mjs";

const origin = process.env.DEMO_SUPPORT_ORIGIN ?? "http://localhost:18865";
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({viewport:{width:1160,height:910}});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(12_000);

  async function send(text) {
    await page.locator("#message").fill(text);
    await page.locator("#send").click();
    await page.waitForFunction(() => !document.querySelector("#send").disabled);
  }

  await page.goto(new URL("/android/", origin).href);
  await page.locator("#agent").selectOption("agent.general_chat");
  await send("Open the synthetic support Conversation");
  const chat = await page.locator("article[data-trace]").evaluate(element => ({...element.dataset}));
  const endpoint = origin + bffPath + "/api/v2/assistants/10000001/conversations/" + chat.conversation;
  await page.getByRole("button",{name:"Transfer",exact:true}).click();
  await page.locator("#support").getByRole("button",{name:"Cancel",exact:true}).click();
  await page.getByText("Simulated Customer Service · Cancelled",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Transfer",exact:true}).click();
  await page.getByText("Simulated Customer Service · Connected",{exact:true}).waitFor();
  const active = await (await page.request.get(endpoint + "/support")).json();
  const blocked = await page.request.post(origin + bffPath + "/api/v2/assistants/10000001/messages",{
    headers:{...await bffWriteHeaders(page,origin),"Idempotency-Key":crypto.randomUUID()},
    data:{conversation_id:chat.conversation,message:"Attempt an ordinary Turn during simulated support"},
  });
  assert.equal(blocked.status(),409);
  const stale = await page.request.post(endpoint+"/support/"+active.handoffId+"/end",{
    headers:{...await bffWriteHeaders(page,origin),"If-Match":'"'+(active.revision+20)+'"',"Idempotency-Key":crypto.randomUUID()},data:{},
  });
  assert.equal(stale.status(),412);
  await send("Synthetic support conversation");
  const messages = await (await page.request.get(endpoint+"/messages")).json();
  const simulated = messages.messages.find(message => message.provenance === "human_support_simulated");
  assert.ok(simulated);
  await page.screenshot({path:reportPath("web-support.png")});
  await page.reload();
  await page.getByText("Simulated Customer Service · Connected",{exact:true}).waitFor();
  await page.getByRole("button",{name:"End handoff",exact:true}).click();
  await page.getByText("Simulated Customer Service · Ended",{exact:true}).waitFor();
  await send("Continue with the original Agent");
  const resumed = await page.locator("article[data-trace]").evaluate(element => ({...element.dataset}));
  assert.equal(resumed.conversation,chat.conversation);

  await page.locator("#new").click();
  await page.locator("#agent").selectOption("");
  await send("I feel unwell and want to go through the health coverage and benefits flow");
  const planTurn = await page.locator("article[data-trace]").evaluate(element => ({...element.dataset}));
  const planEndpoint = origin + bffPath + "/api/v2/assistants/10000001/conversations/" + planTurn.conversation + "/work-state";
  const plan = (await (await page.request.get(planEndpoint)).json()).active_plan;
  assert.equal(plan.state,"RUNNING");
  assert.equal(plan.steps.length,3);
  await page.locator("#work summary").click();
  await page.getByRole("button",{name:"End Plan",exact:true}).waitFor();
  await page.screenshot({path:reportPath("web-plan.png")});
  const outOfScope = await page.request.post(planEndpoint.replace(/work-state$/,"plans/"+crypto.randomUUID()+"/pause-after-step"),{
    headers:{...await bffWriteHeaders(page,origin),"Idempotency-Key":crypto.randomUUID()},data:{stepId:plan.active_step_ref,planVersion:plan.plan_version},
  });
  assert.ok([404,409].includes(outOfScope.status()));
  await page.getByRole("button",{name:"End Plan",exact:true}).click();
  await page.locator("#action-confirm").getByRole("button",{name:"Confirm"}).click();
  await page.getByText("Plan · ABORTED",{exact:true}).waitFor();
  await page.reload();
  await page.locator("#work summary").click();
  await page.getByText("Plan · ABORTED",{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  const result = {
    support:{ chat, id:active.handoffId, cancelledWhileConnecting:true, phase:"ended", provenance:simulated.provenance, resumed,
      ordinaryTurnBlocked:blocked.status(), staleRevision:stale.status(), restored:true },
    plan:{ turn:planTurn, id:plan.plan_instance_id, steps:plan.steps.map(({agent_name,state})=>({agent_name,state})),
      terminal:"ABORTED", foreignPlanStatus:outOfScope.status(), restored:true },
  };
  writeFileSync(reportPath("stage11-support-plan.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result,null,2));
} finally {
  await browser.close();
}
