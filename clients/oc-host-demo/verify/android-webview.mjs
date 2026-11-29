import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";

const sdk = process.env.ANDROID_HOME ?? process.env.HOME + "/Library/Android/sdk";
const serial = process.env.ANDROID_SERIAL ?? "emulator-5554";
const cdpPort = process.env.DEMO_CDP_PORT ?? "18851";
export const adb = (...args) => execFileSync(sdk + "/platform-tools/adb", ["-s", serial, ...args]);

export async function withWebView(port, verify) {
  adb("reverse","tcp:"+port,"tcp:"+port);
  adb("shell","am","force-stop","dev.oc.demo");
  adb("shell","am","start","-W","-n","dev.oc.demo/.DemoActivity","--ei","port",String(port));
  const pid = adb("shell","for n in 1 2 3 4 5; do pidof dev.oc.demo && exit 0; sleep 1; done; exit 1").toString().trim();
  adb("forward","tcp:"+cdpPort,"localabstract:webview_devtools_remote_"+pid);
  const cdp = "http://127.0.0.1:"+cdpPort;
  const appUrl = "http://localhost:" + port + "/android/";
  const isAndroidPage = (url) => url.split("?")[0] === appUrl;
  let targets = [];
  for (let i = 0; i < 40 && !targets.some(target => isAndroidPage(target.url)); i++) {
    try { targets = await (await fetch(cdp+"/json/list")).json(); }
    catch { targets = []; }
    await new Promise(resolve => setTimeout(resolve,125));
  }
  assert.ok(targets.some(target => isAndroidPage(target.url)), "Android WebView target");
  const browser = await chromium.connectOverCDP(cdp);
  try {
    const page = browser.contexts()[0].pages().find(page => isAndroidPage(page.url()));
    assert.ok(page);
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const result = await verify(page);
    assert.deepEqual(errors,[]);
    return result;
  } finally { await browser.close(); }
}
