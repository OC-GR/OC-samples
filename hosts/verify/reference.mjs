import { chromium } from "playwright";
import assert from "node:assert/strict";
import { reportPath } from "./report-path.mjs";

const browser = await chromium.launch({channel: "chrome"});
try {
  const page = await browser.newPage({viewport: {width: 1140, height: 944}});
  await page.goto((process.env.OC_REFERENCE_ORIGIN ?? "http://127.0.0.1:18852") + "/Orch%20Chat.dc.html");
  const controls = page.locator("select");
  await controls.nth(0).selectOption("mobile");
  await page.locator("select:has(option[value='zh'])").first().selectOption("zh");
  const shell = page.locator("select:has(option[value='mobile320'])");
  const keyboard = page.locator("select:has(option[value='on']):has(option[value='off'])").first();
  for (const [width, value] of [[320, "mobile320"], [390, "mobile"]]) {
    await shell.selectOption(value);
    await keyboard.selectOption("on");
    assert.equal(await shell.inputValue(), value);
    await page.screenshot({path: reportPath("reference-" + width + "-zh-keyboard.png")});
  }
} finally {
  await browser.close();
}
