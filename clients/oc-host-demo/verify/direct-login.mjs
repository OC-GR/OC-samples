import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { adb, withWebView } from "./android-webview.mjs";
import { reportPath } from "./report-path.mjs";

const passwordFile = process.env.DEMO_PASSWORD_FILE ?? ".run/direct-password";
const password = readFileSync(passwordFile,"utf8").trim();
const origin = process.env.DEMO_LOCAL_LOGIN_ORIGIN ?? "http://localhost:18876";
const android = process.argv.includes("--android");

async function verifyDirectLogin(page) {
  page.setDefaultTimeout(10_000);
  for (const { name, domain, path } of await page.context().cookies(origin)) {
    if (name === "AIA_SESSION" || name === "AIA_CSRF") {
      await page.context().clearCookies({ name, domain, path });
    }
  }
  await page.goto(new URL("/android/", origin).href);
  await page.locator("#username").fill("admin");
  await page.locator("#identity").fill(password);
  const login = page.waitForResponse(response => response.url().endsWith("/local/login"));
  await page.locator("#host-auth button").click();
  const response = await login;
  assert.equal(response.status(),200);
  const request = response.request().postDataJSON();
  assert.deepEqual(Object.keys(request).sort(),["ciphertext","encryptedKey","iv","keyId"]);
  assert.ok(!JSON.stringify(request).includes(password));
  const cookies = await page.context().cookies();
  assert.ok(cookies.some(cookie => cookie.name === "AIA_SESSION" && cookie.httpOnly && cookie.secure && cookie.sameSite === "Strict"));
  assert.ok(cookies.some(cookie => cookie.name === "AIA_CSRF" && cookie.secure));
  await page.locator("#agent").selectOption("agent.general_chat");
  const stream = page.waitForResponse(value => value.url().endsWith("/messages/stream"));
  await page.locator("#message").fill("Chat through the OC local session");
  await page.locator("#send").click();
  const message = await stream;
  assert.equal(message.status(),200);
  assert.ok(await message.request().headerValue("x-csrf-token"));
  assert.equal(await message.request().headerValue("authorization"),null);
  const reply = page.locator("article[data-trace]");
  await reply.waitFor();
  const receipt = await reply.evaluate(element => ({...element.dataset}));
  await page.reload();
  await page.locator("#history").getByText("Chat through the OC local session",{exact:true}).waitFor();
  assert.equal(await page.locator("#host-auth").isVisible(),false);
  const report = {login:response.status(),stream:message.status(),sessionCookie:true,csrf:true,receipt,restored:true};
  if (android) {
    report.runtime = await page.evaluate(() => navigator.userAgent);
    writeFileSync(reportPath("android-direct-local-session.png"),adb("exec-out","screencap","-p"));
  } else {
    await page.screenshot({path:reportPath("web-direct-local-session.png")});
  }
  const file = android ? "stage11-android-direct-login.json" : "stage11-direct-login.json";
  writeFileSync(reportPath(file),JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report,null,2));
}

if (android) {
  const url = new URL(origin);
  assert.equal(url.origin, `http://localhost:${url.port}`);
  assert.ok(url.port);
  await withWebView(Number(url.port), verifyDirectLogin);
} else {
  const browser = await chromium.launch({channel:"chrome"});
  try {
    await verifyDirectLogin(await browser.newPage({viewport:{width:1000,height:860}}));
  } finally {
    await browser.close();
  }
}
