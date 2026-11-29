import { bffWriteHeaders } from "./bff-requests.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { reportPath } from "./report-path.mjs";

const origin = process.env.DEMO_ANDROID_CLIENT_ORIGIN ?? "http://localhost:18860";
const host = process.env.DEMO_AGENT_UI_HOST ?? "http://127.0.0.1:4184";
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({viewport:{width:1170,height:965}});
  page.setDefaultTimeout(12_000);
  const hostTraffic = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (new URL(request.url()).origin === host) hostTraffic.push(request.allHeaders());
  });
  await page.goto(new URL("/android/", origin).href);
  await page.locator("#agent").selectOption("agent.general_chat");
  await page.locator("#nudges").click();
  const openedResponse = page.waitForResponse(response => response.url().endsWith("/start"));
  await page.locator("#inbox").getByRole("button",{name:"Start review"}).click();
  const opened = await (await openedResponse).json();
  assert.equal(opened.status,"opened");
  await page.locator("iframe[title='H2 performance review']").waitFor();
  const form = page.frameLocator("iframe[title='H2 performance review']");
  await form.getByText("Synthetic reviewer · Analyst").waitFor();
  await form.getByText("Review period · Second half",{exact:true}).waitFor();
  assert.doesNotMatch(await page.locator("#history").innerText(), /"agent_ui"|"createSurface"|"closed_batch"/);
  await page.screenshot({path:reportPath("web-nudge-agent-ui.png")});
  await form.getByRole("radio",{name:/4 · Strong/}).check();
  await form.getByRole("checkbox",{name:"Launch dashboard"}).check();
  const comments = form.getByRole("textbox",{name:"Manager comments"});
  await comments.fill("yes");
  await form.getByRole("button",{name:"Submit review",exact:true}).click();
  await page.locator(".surface-feedback").filter({hasText:"Manager comments must be 20–2,000 characters"}).waitFor();
  assert.equal(await comments.inputValue(),"yes");
  assert.equal(await page.locator("#action-confirm").isVisible(),false);
  await comments.fill("Synthetic review submitted through the released AgentUI runtime.");
  await form.getByRole("button",{name:"Submit review",exact:true}).click();
  const responsePromise = page.waitForResponse(response =>
    response.request().method() === "POST" && response.url().includes("/actions/"));
  await page.locator("#action-confirm").getByRole("button",{name:"Confirm"}).click();
  const response = await responsePromise;
  assert.equal(response.status(),200);
  const receipt = await response.json();
  assert.equal(receipt.task_state,"COMPLETED");
  assert.equal(receipt.conversation_id, opened.conversation_id);
  const { agent_ui_event: event } = response.request().postDataJSON();
  assert.equal(event.protocol,"enterprise-agent-ui/1");
  assert.equal(event.message.action.name,"oc2.hr_review.submit");
  assert.deepEqual(event.message.action.context.period,["h2"]);
  await form.getByText(/This form is closed/).waitFor();
  await page.reload();
  await form.getByText(/This form is closed/).waitFor();
  assert.doesNotMatch(await page.locator("#history").innerText(), /"agent_ui"|"createSurface"|"closed_batch"/);
  await page.screenshot({path:reportPath("web-agent-ui-closed.png")});

  const endpoint = new URL(response.url()).pathname;
  const foreign = endpoint.replace("/" + opened.assistant_number + "/","/10000001/");
  const rejected = await page.request.post(origin+foreign,{
    headers:{...await bffWriteHeaders(page,origin),"Idempotency-Key":crypto.randomUUID()},data:{agent_ui_event:event},
  });
  assert.equal(rejected.status(),404);
  assert.ok(hostTraffic.length > 0);
  assert.ok((await Promise.all(hostTraffic)).every(headers => !headers.cookie && !headers.authorization));
  assert.deepEqual(errors,[]);
  const report = { opened, action:{status:200, protocol:event.protocol, actionName:event.message.action.name,
    task:receipt.task_id, state:receipt.task_state, trace:receipt.trace_id}, closedRestored:true,
    wrongAssistant:404, credentialFreeHostRequests:hostTraffic.length };
  writeFileSync(reportPath("stage11-agent-ui.json"),JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report,null,2));
} finally {
  await browser.close();
}
