import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { reportPath } from "./report-path.mjs";

const api = process.env.DEMO_READINESS_OC_ORIGIN ?? "http://127.0.0.1:18890";
const parent = process.env.DEMO_READINESS_ORIGIN ?? "http://localhost:18892";
const root = api + "/api/management/host-integrations";

async function management(url, expected, { method = "GET", body, revision, token = "admin-token" } = {}) {
  const headers = { authorization: "Bearer " + token };
  if (body) headers["content-type"] = "application/json";
  if (revision) headers["if-match"] = '"' + revision + '"';
  const response = await fetch(url, {
    method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(55_000),
  });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}

const { assistants } = await management(root, 200);
const assistant = assistants.find(item => item.name === "AIA Copilot" && item.available && item.canSave);
assert.ok(assistant);
const saved = await management(root, 201, { method: "POST", body: {
  assistantId: assistant.id, settings: {
    name: "Independent Demo Web BFF", platform: "WEB", mode: "BFF", layout: "FULL_PAGE",
    clients: [parent], capabilities: [], signInProfile: "HOST_SESSION", returnTarget: null, streamIdleSeconds: 60,
  },
} });
assert.equal(saved.state, "SAVED");
const endpoint = root + "/" + saved.id;
const request = { method: "POST", body: { parent }, revision: saved.revision };
await management(endpoint + "/verify", 403, { ...request, token: "member-token" });
const ready = await management(endpoint + "/verify", 200, request);
assert.equal(ready.state, "READY");
assert.ok(ready.activityId);
assert.equal(ready.checks.find(check => check.name === "signIn")?.detail, "HOST_SESSION_VERIFIED");
const reopened = await management(endpoint, 200);
assert.equal(reopened.state, "READY");
assert.equal((await management(endpoint + "/verify", 412, { ...request, revision: "99" })).revision, saved.revision);
const digest = createHash("sha256").update(parent).digest("hex");
const missingSession = await fetch(parent + "/oc-bff/api/v2/assistants/10000001/host-readiness/" + digest + "/" + randomUUID());
assert.equal(missingSession.status, 401);

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1160, height: 900 } });
  await page.goto(parent);
  await page.getByLabel("Agent", { exact: true }).selectOption("agent.general_chat");
  await page.getByRole("textbox", { name: "消息" }).fill("Independent BFF chat after Host verification.");
  await page.getByRole("button", { name: "发送" }).click();
  await page.getByText(/Demo response: Independent BFF chat after Host verification/).waitFor();
  const conversation = new URL(page.url()).searchParams.get("conversation");
  assert.ok(conversation);
  await page.screenshot({ path: reportPath("web-bff-ready-chat.png") });
  const evidence = {
    ocRevision: "3fa05931167372bb469f0cb44d04c30e2aa507f0",
    hostId: ready.id, revision: ready.revision, saved: saved.state, verified: ready.state,
    reopened: reopened.state, checks: ready.checks, activityId: ready.activityId,
    managementMember: 403, staleRevision: 412, missingSession: missingSession.status, conversation,
  };
  writeFileSync(reportPath("stage11-bff-readiness.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  await browser.close();
}
