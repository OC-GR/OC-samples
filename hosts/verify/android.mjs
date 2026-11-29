import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { reportPath } from "./report-path.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.DEMO_PLAYWRIGHT ?? "playwright");
const sdk = process.env.ANDROID_HOME ?? process.env.HOME + "/Library/Android/sdk";
const serial = process.env.ANDROID_SERIAL ?? "emulator-5554";
const adb = (...args) => execFileSync(sdk + "/platform-tools/adb", ["-s", serial, ...args]);
const screenshot = (name) => writeFileSync(reportPath(name + ".png", process.env.DEMO_DEVICE_EVIDENCE),
  adb("exec-out", "screencap", "-p"));
const endpoint = "http://127.0.0.1:" + (process.env.DEMO_CDP_PORT ?? 18851);
const screenshots = [];

async function attachedPage(browser, pageUrl) {
  const targets = await (await fetch(endpoint + "/json/list")).json();
  const attached = targets.find((target) => target.type === "page" && target.url.split("?")[0] === pageUrl
    && JSON.parse(target.description).attached);
  assert.ok(attached, "WebView must be attached to the activity window");
  for (const page of browser.contexts()[0].pages()) {
    const session = await page.context().newCDPSession(page);
    const { targetInfo } = await session.send("Target.getTargetInfo");
    await session.detach();
    if (targetInfo.targetId === attached.id) return page;
  }
  throw new Error("Attached WebView target is missing");
}

async function geometry(page, width, keyboard) {
  const result = await page.evaluate(() => {
    const box = (selector) => {
      const { x, y, width, height, right, bottom } = document.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height, right, bottom };
    };
    return {
      cssWidth: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth,
      visualHeight: visualViewport.height, visualTop: visualViewport.offsetTop,
      message: box("#message"), send: box("#send"),
      agent: box("#agent"), tasks: box("#tasks"),
    };
  });
  assert.equal(result.cssWidth, width);
  assert.equal(result.scrollWidth, width);
  assert.ok(result.message.width >= 180);
  assert.ok(result.message.right <= result.send.x);
  assert.ok(result.tasks.bottom <= result.agent.y);
  assert.ok(result.agent.bottom <= result.message.y);
  if (result.send.bottom > result.visualHeight + result.visualTop + 1) {
    screenshot("android-geometry-failure");
    assert.fail(JSON.stringify(result));
  }
  screenshots.push({ width, keyboard, language: await page.locator("html").getAttribute("lang"), ...result });
  return result;
}

async function submit(page, replyCount) {
  await page.locator("#send").click();
  const reply = page.locator("article[data-trace]").nth(replyCount - 1);
  await reply.waitFor();
  await page.waitForFunction(() => !document.getElementById("send").disabled);
  assert.ok((await reply.textContent()).length > 0);
  return reply.evaluate((element) => ({ ...element.dataset }));
}

const runtime = {
  serial, api: adb("shell", "getprop", "ro.build.version.sdk").toString().trim(),
  webview: adb("shell", "dumpsys", "webviewupdate").toString().match(/Current WebView package \(name, version\): (.+)/)?.[1],
};
const results = [];
try {
  adb("shell", "wm", "density", "160");
  for (const width of [320, 390]) {
    adb("shell", "wm", "size", width + "x" + (width === 320 ? 720 : 844));
    const port = process.env.DEMO_PORT ?? "18850";
    const pageUrl = "http://localhost:" + port + "/android/";
    adb("shell", "am", "force-stop", "dev.oc.demo");
    let pid;
    for (let attempt = 0; attempt < 3 && !pid; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 600));
      adb("shell", "am", "start", "-W", "-n", "dev.oc.demo/.DemoActivity", "--ei", "port", port);
      pid = adb("shell", "for n in 1 2 3 4 5; do pidof dev.oc.demo && break; sleep 1; done").toString().trim();
    }
    assert.match(pid ?? "", /^\d+$/);
    adb("forward", "tcp:" + (process.env.DEMO_CDP_PORT ?? 18851), "localabstract:webview_devtools_remote_" + pid);
    const start = Date.now();
    let browser;
    for (;;) {
      try {
        const target = await fetch(endpoint + "/json/list");
        if ((await target.json()).some((row) => row.url.split("?")[0] === pageUrl)) {
          browser = await chromium.connectOverCDP(endpoint);
          break;
        }
      } catch (error) {
        if (Date.now() - start > 25_000) throw error;
      }
      if (Date.now() - start > 25_000) throw new Error("WebView startup timed out");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const errors = [];
    try {
      const page = await attachedPage(browser, pageUrl);
      page.on("pageerror", (error) => errors.push(error.message));
      page.setDefaultTimeout(8_000);
      const locale = page.locator("#locale");
      const message = page.locator("#message");
      const agent = page.locator("#agent");
      await agent.locator("option[value='agent.travel_consultant']").waitFor({state:"attached"});
      if ((await page.locator("html").getAttribute("lang")) !== "en") await locale.click();
      await agent.selectOption("agent.travel_consultant");
      await message.fill("Help me plan a trip to Tokyo");
      const first = await submit(page, 1);
      await agent.selectOption("agent.university_advisor");
      await message.fill("Help me choose a university");
      const second = await submit(page, 2);
      assert.equal(first.conversation, second.conversation);
      const bars = page.locator("#tasks details");
      assert.equal(await bars.count(), 2);
      assert.match(await bars.nth(0).innerText(), /University Advisor.*Active/s);
      assert.match(await bars.nth(1).innerText(), /Travel Consultant.*Suspended/s);
      const taskIDs = await bars.locator("div").allTextContents();
      for (const index of [0, 1]) await bars.nth(index).locator("summary").click();
      assert.equal(await page.locator("#tasks details[open]").count(), 2);
      await locale.click();
      assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
      assert.match(await bars.nth(1).innerText(), /已暂停/);
      const hidden = await geometry(page, width, false);
      screenshot("android-" + width + "-zh-tasks-open");
      const textarea = await message.boundingBox();
      adb("shell", "input", "tap", String(Math.round(textarea.x + 20)), String(Math.round(textarea.y + 39)));
      await page.waitForFunction((height) => visualViewport.height < height - 100, hidden.visualHeight);
      const input = await message.boundingBox();
      adb("shell", "input", "text", "Please%suse%ssmall%sclassesx");
      adb("shell", "input", "keyevent", "67");
      assert.ok(input);
      await page.waitForFunction(() => document.getElementById("message").value === "Please use small classes");
      assert.equal(await message.inputValue(), "Please use small classes");
      await geometry(page, width, true);
      screenshot("android-" + width + "-zh-keyboard");
      const third = await submit(page, 3);
      assert.equal(third.conversation, first.conversation);
      if (await page.evaluate((height) => visualViewport.height < height - 100, hidden.visualHeight)) {
        adb("shell", "input", "keyevent", "4");
      }
      await page.waitForFunction((height) => visualViewport.height >= height, hidden.visualHeight);
      for (const index of [0, 1]) await bars.nth(index).locator("summary").click();
      assert.equal(await page.locator("#tasks details[open]").count(), 0);
      await locale.click();
      assert.equal(await page.locator("html").getAttribute("lang"), "en");
      await message.fill("Keep the next response brief");
      const fourth = await submit(page, 4);
      assert.equal(fourth.conversation, first.conversation);
      await geometry(page, width, false);
      assert.match(adb("shell", "dumpsys", "window").toString(), /mCurrentFocus=.*dev\.oc\.demo/);
      screenshot("android-" + width + "-en-keyboard-hidden");
      assert.deepEqual(errors, []);
      results.push({width, taskIDs, receipts: [first, second, third, fourth], errors});
    } finally {
      await browser.close();
    }
  }
} finally {
  adb("shell", "wm", "size", "reset");
  adb("shell", "wm", "density", "reset");
}
console.log(JSON.stringify({ runtime, results, screenshots }, null, 2));
