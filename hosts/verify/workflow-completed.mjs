import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { bffPath } from "./bff-requests.mjs";
import { adb, withWebView } from "./android-webview.mjs";
import { reportPath } from "./report-path.mjs";

const origin = process.env.DEMO_WORKFLOW_ORIGIN ?? "http://localhost:18869";
const expected = process.env.DEMO_WORKFLOW_EXPECTED_REPLY ?? "Synthetic workflow completed";
const message = process.env.DEMO_WORKFLOW_MESSAGE ?? "Review the synthetic contract OC Demo 001.";
const android = process.argv.includes("--android");

async function verifyWorkflow(page) {
  page.setDefaultTimeout(90_000);
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto(new URL("/android/", origin).href);
  const assistant = page.locator("#assistant");
  await assistant.selectOption({ label: "Workflow Review" });
  await page.locator("#message").fill(message);
  const stream = page.waitForResponse(response => response.url().endsWith("/messages/stream"));
  await page.locator("#send").click();
  assert.equal((await stream).status(), 200);
  const reply = page.locator("#history article.assistant[data-turn][data-trace]");
  await reply.waitFor();
  assert.equal((await reply.textContent()).trim(), expected);
  const turn = await reply.evaluate(node => ({ ...node.dataset }));
  const conversation = new URL(page.url()).searchParams.get("conversation");
  assert.ok(conversation);
  const runsPath = `${bffPath}/api/v2/assistants/${await assistant.inputValue()}/conversations/${conversation}/workflow-runs`;
  await page.reload();
  await page.locator("#history article.assistant").getByText(expected, { exact: true }).waitFor();
  const response = await page.request.get(origin + runsPath);
  assert.equal(response.status(), 200);
  const [run] = await response.json();
  assert.equal(run.providerState, "completed");
  assert.equal(run.taskState, "COMPLETED");
  await page.locator("#work summary").click();
  const refresh = page.waitForResponse(result => result.url().endsWith(`/${run.operationId}/refresh`));
  await page.getByRole("button", { name: "Check status", exact: true }).click();
  const checked = await refresh;
  assert.equal(checked.status(), 200);
  const queried = await checked.json();
  assert.equal(queried.checkOutcome, "CONFIRMED");
  assert.equal(queried.providerState, "completed");
  assert.equal(queried.taskState, "COMPLETED");
  assert.deepEqual(pageErrors, []);
  const evidence = { conversation, turn, run, queried, reopened: true };
  if (android) {
    evidence.runtime = await page.evaluate(() => navigator.userAgent);
    writeFileSync(reportPath("android-workflow-completed.png"), adb("exec-out", "screencap", "-p"));
  } else {
    await page.screenshot({ path: reportPath("web-workflow-completed.png") });
  }
  const file = android ? reportPath("android-workflow-completed.json") : reportPath("workflow-completed.json");
  writeFileSync(file, JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify(evidence, null, 2));
}

if (android) {
  const url = new URL(origin);
  assert.equal(url.origin, `http://localhost:${url.port}`);
  assert.ok(url.port);
  await withWebView(Number(url.port), verifyWorkflow);
} else {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await verifyWorkflow(await browser.newPage({ viewport: { width: 1160, height: 900 } }));
  } finally {
    await browser.close();
  }
}
