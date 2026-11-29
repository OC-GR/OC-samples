import { bffPath, bffWriteHeaders } from "./bff-requests.mjs";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { reportPath } from "./report-path.mjs";

const origin = process.env.DEMO_NUDGE_ORIGIN ?? "http://localhost:18879";
const upstream = process.env.DEMO_NUDGE_OC_ORIGIN ?? "http://127.0.0.1:18877";
const ingress = "/api/integrations/nudges/hr-system/events";

async function issue(title) {
  const now = new Date();
  const stamp = String(Math.floor(now.getTime()/1000));
  const body = JSON.stringify({ schema:"oc2.nudge@1",event_id:"demo-"+randomUUID(),
    occurred_at:now.toISOString(),recipient_external_id:"e2e-admin",title,
    message:"Synthetic reminder for the independent Host.",priority:"normal" });
  const digest = createHash("sha256").update(body).digest("hex");
  const signed = createHmac("sha256","synthetic-hr-current-secret")
    .update("v1."+stamp+".POST."+ingress+"."+digest).digest("hex");
  const response = await fetch(upstream+ingress,{method:"POST",body,signal:AbortSignal.timeout(5000),headers:{
    "Content-Type":"application/json","X-Forwarded-Proto":"https",
    "X-OC2-Source":"hr-system","X-OC2-Key-Id":"current","X-OC2-Timestamp":stamp,
    "X-OC2-Signature":"v1="+signed,
  }});
  const text = await response.text();
  assert.equal(response.status,202,text);
  return JSON.parse(text);
}

const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({viewport:{width:1020,height:870}});
  page.setDefaultTimeout(18_000);
  await page.addInitScript(() => {
    window.ocNudgeHints = 0;
    addEventListener("oc-demo:nudge-refresh", () => { window.ocNudgeHints++; });
  });
  const marker = Date.now();
  const liveTitle = "Live synthetic HR reminder " + marker;
  const gapTitle = "Reconnect synthetic HR reminder " + marker;
  const streamReady = page.waitForRequest(request => request.url().endsWith("/nudges/stream"));
  await page.goto(new URL("/android/", origin).href);
  await page.locator("#agent").selectOption("agent.general_chat");
  await page.locator("#nudges").click();
  await page.locator("#inbox").getByText("Mobile reminder",{exact:true}).waitFor();
  await streamReady;
  const initialHintCount = await page.evaluate(() => window.ocNudgeHints);
  const live = await issue(liveTitle);
  await page.locator("#inbox").getByText(liveTitle,{exact:true}).waitFor();
  await page.waitForFunction(count => window.ocNudgeHints > count,initialHintCount);
  console.error("Received the live Nudge through SSE.");

  let streams = 0;
  let gap;
  const gapIssued = Promise.withResolvers();
  await page.route("**/nudges/stream",async route => {
    if (++streams === 1) {
      try {
        gap = await issue(gapTitle);
        await route.fulfill({status:200, contentType:"text/event-stream", body:""});
        gapIssued.resolve();
      } catch (error) {
        gapIssued.reject(error);
        await route.abort().catch(() => {});
      }
    } else await route.continue();
  });
  await page.reload();
  await gapIssued.promise;
  console.error("Issued a Nudge during the simulated disconnect.");
  await page.locator("#agent").selectOption("agent.general_chat");
  await page.locator("#nudges").click();
  await page.locator("#inbox").getByText(gapTitle,{exact:true}).waitFor();
  console.error("Recovered the Nudge in the inbox.");
  await page.waitForFunction(() => document.getElementById("inbox").children.length >= 6);
  const resource = origin+bffPath+"/api/v2/assistants/10000001/nudges/"+gap.nudge_id;
  const readResponse = await page.request.post(resource+"/read",{
    headers:{...await bffWriteHeaders(page,origin),"Idempotency-Key":randomUUID()},timeout:5000,
  });
  assert.equal(readResponse.status(),200);
  const read = await readResponse.json();
  assert.ok(read.read_at);
  console.error("Persisted the Nudge read receipt.");
  const associated = await page.request.post(resource+"/associate",{
    data:{mode:"new"},headers:{...await bffWriteHeaders(page,origin),"Idempotency-Key":randomUUID()},timeout:5000,
  });
  assert.equal(associated.status(),200);
  const association = await associated.json();
  assert.ok(association.conversation_id);
  await page.goto(origin + "/android/?assistant=10000001&conversation=" + association.conversation_id);
  await page.locator("#history").getByText(/Synthetic reminder for the independent Host/).waitFor();
  await page.reload();
  assert.equal(new URL(page.url()).searchParams.get("conversation"),association.conversation_id);
  await page.locator("#history").getByText(/Synthetic reminder for the independent Host/).waitFor();
  const denied = await page.request.post(origin+bffPath+"/api/v2/assistants/10000001/nudges/"+live.nudge_id+"/start",{headers:await bffWriteHeaders(page,origin)});
  assert.equal(denied.status(),404);
  await page.screenshot({path:reportPath("web-nudge-association.png")});
  const result = {live, gap, streams, readAt:read.read_at, conversation:association.conversation_id,
    restored:true, nonActionActivation:denied.status()};
  writeFileSync(reportPath("stage11-nudge.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result,null,2));
} finally { await browser.close(); }
