import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { adb, withWebView } from "./android-webview.mjs";
import { reportPath } from "./report-path.mjs";

const screenshot = (name) => writeFileSync(reportPath(name + ".png"), adb("exec-out", "screencap", "-p"));

async function send(page, message) {
  await page.locator("#message").fill(message);
  await page.locator("#send").click();
  await page.waitForFunction(() => !document.getElementById("send").disabled);
}

const actionPort = Number(process.env.DEMO_ACTION_PORT ?? 18860);
const supportPort = Number(process.env.DEMO_SUPPORT_PORT ?? 18865);
const agentUiPort = Number(process.env.DEMO_AGENT_UI_PORT ?? 4184);
adb("reverse","tcp:"+agentUiPort,"tcp:"+agentUiPort);

const action = await withWebView(actionPort, async (page) => {
  const host = "http://127.0.0.1:" + agentUiPort;
  const headers = [];
  page.on("request",request => { if (new URL(request.url()).origin === host) headers.push(request.allHeaders()); });
  const prompt = "Start a synthetic performance review";
  await page.locator("#agent").selectOption("agent.general_chat");
  await send(page, prompt);
  await page.getByText("Demo response: " + prompt, { exact: true }).waitFor();
  await page.locator("#new").click();
  assert.equal(await page.locator("#agent").inputValue(), "");
  await send(page, prompt);
  const form = page.frameLocator("iframe[title='H2 performance review']");
  await form.getByText("Synthetic employee · Analyst").waitFor();
  await page.locator("#agent").selectOption("agent.expense_claim_fixture");
  await page.waitForFunction(() => !document.getElementById("agent").disabled);
  const conversation = new URL(page.url()).searchParams.get("conversation");
  const selected = await page.evaluate(async id => (await fetch("/oc-bff/api/v2/assistants/10000001/conversations/"+id+"/agent-selection")).json(),conversation);
  assert.equal(selected.selected_agent_id,"agent.expense_claim_fixture");
  await form.getByRole("radio",{name:"Second half",exact:true}).check();
  await form.getByRole("radio",{name:/4 · Strong/}).check();
  await form.getByRole("textbox",{name:"Manager comments"}).fill("Android synthetic HR review while Expense is the selected Agent.");
  screenshot("android-agent-ui");
  await form.getByRole("button",{name:"Submit review",exact:true}).click();
  const submitted = page.waitForResponse(response => response.request().method()==="POST" && response.url().includes("/actions/"));
  await page.locator("#action-confirm").getByRole("button",{name:"Confirm"}).click();
  const response = await submitted;
  assert.equal(response.status(),200);
  const receipt = await response.json();
  assert.equal(receipt.task_state,"COMPLETED");
  assert.equal(receipt.conversation_id,conversation);
  assert.equal(response.request().postDataJSON().agent_ui_event.message.action.name,"oc2.hr_review.submit");
  await page.reload();
  await form.getByText(/This form is closed/).waitFor();
  screenshot("android-agent-ui-closed");
  assert.ok(headers.length);
  assert.ok((await Promise.all(headers)).every(entry => !entry.authorization && !entry.cookie));
  const nudge = JSON.parse(readFileSync(reportPath("stage11-agent-ui.json"),"utf8")).opened;
  await page.locator("#nudges").click();
  const again = page.waitForResponse(value => value.url().endsWith("/start"));
  await page.locator("#inbox").getByRole("button",{name:"Start review",exact:true}).click();
  const reopened = await (await again).json();
  assert.equal(reopened.conversation_id,nudge.conversation_id);
  await form.getByText(/This form is closed/).waitFor();
  return {conversation,selected:selected.selected_agent_id,task:receipt.task_id,trace:receipt.trace_id,
    state:receipt.task_state,nudgeReopened:reopened.conversation_id,credentialFreeHostRequests:headers.length};
});

const support = await withWebView(supportPort, async (page) => {
  await page.locator("#agent").selectOption("agent.general_chat");
  await send(page,"Open an Android synthetic handoff");
  const receipt = await page.locator("article[data-trace]").evaluate(element => ({...element.dataset}));
  await page.getByRole("button",{name:"Transfer",exact:true}).click();
  await page.getByText("Simulated Customer Service · Connected",{exact:true}).waitFor();
  await send(page,"Message sent from Android WebView");
  await page.getByText("Thanks. I received your message in this simulated Customer Service session.",{exact:true}).waitFor();
  await page.reload();
  await page.getByText("Simulated Customer Service · Connected",{exact:true}).waitFor();
  screenshot("android-support");
  await page.getByRole("button",{name:"End handoff",exact:true}).click();
  await page.getByText("Simulated Customer Service · Ended",{exact:true}).waitFor();
  return {receipt,recovered:true,state:"ended"};
});

const results = {action,support};
writeFileSync(reportPath("stage11-android-journeys.json"),JSON.stringify(results,null,2)+"\n");
console.log(JSON.stringify(results,null,2));
