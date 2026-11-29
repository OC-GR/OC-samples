import { bffPath, bffWriteHeaders } from "./bff-requests.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { reportPath } from "./report-path.mjs";

const origin = process.env.DEMO_WORKFLOW_ORIGIN ?? "http://localhost:18869";
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({viewport:{width:1160,height:930}});
  page.setDefaultTimeout(12_000);
  const failures = [];
  page.on("pageerror", error => failures.push(error.message));
  await page.goto(new URL("/android/", origin).href);
  await page.locator("#assistant").selectOption({label:"Workflow Review"});
  async function run(text) {
    await page.locator("#new").click();
    await page.locator("#message").fill(text);
    await page.locator("#send").click();
    await page.locator("#work summary").click();
    await page.getByRole("button",{name:"End Task",exact:true}).waitFor();
    const conversation = new URL(page.url()).searchParams.get("conversation");
    const base = origin + bffPath + "/api/v2/assistants/" + await page.locator("#assistant").inputValue()
      + "/conversations/" + conversation + "/workflow-runs";
    return { conversation, base };
  }
  const first = await run("Review a contract using the synthetic Workflow");
  const query = page.waitForResponse(response => response.url().endsWith("/refresh"));
  await page.getByRole("button",{name:"Check status",exact:true}).click();
  const checked = await (await query).json();
  assert.equal(checked.providerState,"running");
  assert.equal(checked.checkOutcome,"CONFIRMED");
  const stop = page.waitForResponse(response => response.url().endsWith("/stop"));
  await page.getByRole("button",{name:"End Task",exact:true}).click();
  await page.locator("#action-confirm").getByRole("button",{name:"Confirm"}).click();
  const stopped = await (await stop).json();
  assert.equal(stopped.stopOutcome,"ACKNOWLEDGED");
  await page.getByText(/Workflow.*cancelled.*CANCELLED/).waitFor();
  const terminal = (await (await page.request.get(first.base)).json())[0];
  assert.equal(terminal.providerState,"cancelled");
  assert.equal(terminal.taskState,"CANCELLED");
  await page.screenshot({path:reportPath("web-workflow-cancelled.png")});
  await page.reload();
  await page.locator("#work summary").click();
  await page.getByText(/Workflow.*cancelled.*CANCELLED/).waitFor();

  const second = await run("Review a contract with an uncertain stop");
  const stopUnconfirmed = page.waitForResponse(response => response.url().endsWith("/stop"));
  await page.getByRole("button",{name:"End Task",exact:true}).click();
  await page.locator("#action-confirm").getByRole("button",{name:"Confirm"}).click();
  const unconfirmed = await (await stopUnconfirmed).json();
  assert.equal(unconfirmed.stopOutcome,"UNCONFIRMED");
  const checkAgain = page.waitForResponse(response => response.url().endsWith("/refresh"));
  await page.getByRole("button",{name:"Check status",exact:true}).click();
  const afterFailure = await (await checkAgain).json();
  assert.equal(afterFailure.providerState,"running");
  assert.equal(afterFailure.taskState,"ACTIVE");
  await page.screenshot({path:reportPath("web-workflow-unconfirmed.png")});
  const wrong = await page.request.post(second.base+"/"+crypto.randomUUID()+"/refresh",{data:{},headers:await bffWriteHeaders(page,origin)});
  assert.equal(wrong.status(),404);
  assert.deepEqual(failures,[]);
  const result={first:{conversation:first.conversation,checked,stopped,terminal,restored:true},
    second:{conversation:second.conversation,unconfirmed,afterFailure,unknownOperation:wrong.status()}};
  writeFileSync(reportPath("stage11-workflow.json"),JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result,null,2));
} finally { await browser.close(); }
