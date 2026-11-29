import assert from "node:assert/strict";
import { chromium } from "playwright";

const origin = process.env.DEMO_WEB_ORIGIN ?? "http://localhost:5173";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);

  const agent = page.getByLabel("Agent", { exact: true });
  await agent.selectOption("agent.general_chat");
  await page.getByRole("textbox", { name: "消息" }).fill("Hello from the React Assistant Demo.");
  const stream = page.waitForResponse((response) => response.url().endsWith("/messages/stream"));
  await page.getByRole("button", { name: "发送" }).click();
  assert.equal((await stream).status(), 200);
  await page.getByText(/Demo response: Hello from the React Assistant Demo/).waitFor();

  await page.getByRole("button", { name: "新会话" }).click();
  await page.getByRole("button", { name: "试试 HR 评审表单" }).click();
  await page.getByRole("button", { name: "发送" }).click();
  const form = page.frameLocator('iframe[title="H2 performance review"]');
  await form.getByRole("radio", { name: "Second half", exact: true }).check();
  await form.getByRole("radio", { name: /4 · Strong/ }).check();
  const comments = form.getByRole("textbox", { name: "Manager comments" });
  await comments.fill("Short");
  await form.getByRole("button", { name: "Submit review", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "评语需填写" }).waitFor();
  assert.equal(await comments.inputValue(), "Short");
  await comments.fill("Synthetic review from the React Assistant Demo.");
  const submitted = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().includes("/actions/"));
  await form.getByRole("button", { name: "Submit review", exact: true }).click();
  const response = await submitted;
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).task_state, "COMPLETED");
  await form.getByText(/This form is closed/).waitFor();
  await page.reload();
  await form.getByText(/This form is closed/).waitFor();
  assert.deepEqual(errors, []);
  console.log("React Assistant chat, AgentUI action and conversation restoration passed");
} finally {
  await browser.close();
}
