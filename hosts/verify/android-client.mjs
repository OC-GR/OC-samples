import { bffPath } from "./bff-requests.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { reportPath } from "./report-path.mjs";

const browser = await chromium.launch({channel:"chrome"});
const base = process.env.DEMO_ANDROID_CLIENT_ORIGIN ?? "http://localhost:18860";
const direct = process.env.DEMO_DIRECT_ORIGIN ?? "http://localhost:18861";
const badScope = "/api/v2/assistants/99999999/capabilities";
const report = {};

async function send(page, text, index) {
  await page.locator("#message").fill(text);
  await page.locator("#send").click();
  const response = page.locator("article.assistant").nth(index);
  await response.waitFor({state:"attached"});
  await page.waitForFunction(() => !document.querySelector("#send").disabled);
  return response;
}

try {
  const page = await browser.newPage({viewport:{width:1160,height:900}});
  page.setDefaultTimeout(12_000);
  const errors = [];
  const events = [];
  const calls = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith(bffPath + "/api/")) {
      calls.push({method:request.method(), url:new URL(request.url()).pathname,
        clientSendsAuthorization:"authorization" in request.headers()});
    }
  });
  await page.addInitScript(() => {
    window.demoReceipts = [];
    addEventListener("oc-demo:lifecycle", event => demoReceipts.push(event.detail));
  });
  const unauthorized = await page.request.get(base + bffPath + "/api/v2/assistants");
  assert.equal(unauthorized.status(), 401);
  await page.goto(new URL("/android/", base).href);
  await page.locator("#assistant option").first().waitFor({state:"attached"});
  assert.ok(await page.locator("#assistant option").count() >= 2);
  await page.locator("#agent").selectOption("agent.general_chat");
  const streaming = page.waitForResponse(value => value.url().endsWith("/messages/stream"));
  const reply = await send(page, "Hello from the independent Web Demo", 0);
  const live = await streaming;
  assert.equal(live.status(), 200);
  assert.ok(Number(await reply.getAttribute("data-deltas")) > 0);
  assert.match(await reply.textContent(), /Demo response: Hello/);
  const initial = await reply.evaluate(element => ({...element.dataset}));
  await page.screenshot({path:reportPath("web-chat.png")});
  await page.reload();
  await page.locator("#history").getByText("Hello from the independent Web Demo",{exact:true}).waitFor();
  assert.equal(await page.locator("article").count(), 2);

  let submissions = 0;
  await page.route("**/messages/stream", async route => {
    submissions++;
    const liveStream = await route.fetch();
    const data = await liveStream.text();
    assert.match(data, /event: message\.completed/);
    const firstFrame = data.split(/\r?\n\r?\n/)[0];
    assert.match(firstFrame, /event: message\.started/);
    await route.fulfill({status:200, contentType:"text/event-stream", body:firstFrame+"\n\n"});
  }, {times:1});
  const recovered = await send(page, "Recover one already committed Turn", 1);
  assert.equal(await recovered.getAttribute("data-recovery"), "completed");
  assert.equal(await recovered.getAttribute("data-conversation"), initial.conversation);
  assert.match(await recovered.textContent(), /Recover one already committed Turn/);
  assert.equal(submissions, 1);
  const restoredTurn = await recovered.getAttribute("data-turn");
  assert.ok(calls.some(call => call.method === "GET" && call.url.endsWith("/turns/" + restoredTurn)));
  await page.screenshot({path:reportPath("web-recovered.png")});
  await page.locator("#locale").click();
  await page.waitForFunction(() => demoReceipts.some(event => event.event === "app.context_changed"));
  await page.locator("#locale").click();
  await page.locator("#close").click();
  await page.waitForFunction(() => demoReceipts.some(event => event.event === "chat.closed"));
  events.push(...await page.evaluate(() => demoReceipts));
  const scope = await page.request.get(base + bffPath + badScope);
  assert.equal(scope.status(), 404);
  assert.ok(calls.every(call => !call.clientSendsAuthorization));
  const cookies = await page.context().cookies();
  assert.ok(cookies.some(cookie => cookie.name.startsWith("oc_demo_host_") && cookie.httpOnly));
  assert.deepEqual(errors, []);
  report.bff = {initial, restoredTurn, submissions, failures: {unauthorized:401, unknownAssistant:404},
    lifecycle:events.map(({event, event_id, trace_id, status}) => ({event, event_id, trace_id, status}))};

  const directPage = await browser.newPage();
  await directPage.goto(new URL("/android/", direct).href);
  await directPage.locator("#identity").fill("member-token");
  const discovery = directPage.waitForRequest(request => request.url().endsWith("/api/v2/assistants") &&
    Boolean(request.headers().authorization));
  await directPage.locator("#host-auth button").click();
  const discoveryRequest = await discovery;
  assert.equal(await discoveryRequest.headerValue("authorization"), "Bearer member-token");
  await directPage.locator("#agent").selectOption("agent.general_chat");
  const directReply = await send(directPage, "Synthetic Direct identity", 0);
  assert.match(await directReply.textContent(), /Synthetic Direct identity/);
  assert.equal((await directPage.context().cookies()).some(cookie => cookie.name.startsWith("oc_demo_host_")), false);
  report.direct = await directReply.evaluate(element => ({...element.dataset}));
  await directPage.screenshot({path:reportPath("web-direct.png")});
  await writeFileSync(reportPath("stage11-web.json"), JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report,null,2));
} finally {
  await browser.close();
}
