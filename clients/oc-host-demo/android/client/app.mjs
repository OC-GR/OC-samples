import { api, assistantPath, connectHostSession, frames, setDirectIdentity } from "../../shared/oc.mjs";
import { localLogin } from "../../shared/local-login.mjs";

const el = (id) => document.getElementById(id);
const localeButton = el("locale");
const assistant = el("assistant");
const agent = el("agent");
const message = el("message");
const history = el("history");
const tasks = el("tasks");
const send = el("send");
const error = el("error");
const reset = el("new");
const conversations = el("conversation");
const welcome = el("welcome");
const inbox = el("inbox");
const words = {
  en: { new: "New chat", send: "Send", draft: "Message", empty: "Start a Conversation",
    auto: "Automatic", task: "Task", error: "Request failed", interrupted: "Stream ended before completion",
    ACTIVE: "Active", SUSPENDED: "Suspended", AWAITING_ACTION: "Awaiting action",
    conversation: "Conversation", close: "Close", open: "Open", select: "Select", recovered: "Reply recovered",
    unconfirmed: "Reply could not be confirmed", noNudges: "No Nudges", markRead: "Mark read",
    syntheticIdentity: "Synthetic identity", signIn: "Sign in", confirmAction: "Submit this Action?",
    cancel: "Cancel", confirm: "Confirm", surfaceUnavailable: "AgentUI form unavailable" },
  "zh-CN": { new: "新对话", send: "发送", draft: "输入消息", empty: "开始 Conversation",
    auto: "自动选择", task: "Task", error: "请求失败", interrupted: "回复中断",
    ACTIVE: "进行中", SUSPENDED: "已暂停", AWAITING_ACTION: "等待操作",
    conversation: "Conversation", close: "关闭", open: "打开", select: "请选择", recovered: "已恢复回复",
    unconfirmed: "无法确认回复", noNudges: "暂无 Nudge", markRead: "标为已读",
    syntheticIdentity: "合成身份", signIn: "登录", confirmAction: "提交此 Action？",
    cancel: "取消", confirm: "确认", surfaceUnavailable: "AgentUI 表单不可用" },
};
Object.assign(words.en, {
  work: "Task / Workflow / Plan", check: "Check status", stop: "End Task", resume: "Resume",
  pause: "Pause after step", endPlan: "End Plan", noWorkflow: "No Workflow runs",
  support: "Simulated Customer Service", connect: "Transfer", endSupport: "End handoff",
  username: "Username", password: "Password", credentialKey: "Invalid OC login key",
  connecting: "Connecting", connected: "Connected", cancelled: "Cancelled", ended: "Ended",
  offline: "Offline", failed: "Failed", timeout: "Timed out", available: "Available",
  associate: "Add to Conversation", associated: "Open Conversation", nudgeDisabled: "Nudge delivery is disabled",
  hrReviewRequirements: "Select an overall rating and enter 20–2,000 characters in Manager comments.",
  hrReviewComments: "Manager comments must be 20–2,000 characters. Leading and trailing spaces do not count toward the minimum.",
  hrReviewRating: "Select an overall rating.",
});
Object.assign(words["zh-CN"], {
  work: "Task / Workflow / Plan", check: "查询状态", stop: "结束 Task", resume: "继续",
  pause: "本步后暂停", endPlan: "结束 Plan", noWorkflow: "暂无 Workflow 运行",
  support: "模拟客服", connect: "转接", endSupport: "结束转接",
  username: "用户名", password: "密码", credentialKey: "OC 登录公钥不可用",
  connecting: "连接中", connected: "已连接", cancelled: "已取消", ended: "已结束",
  offline: "离线", failed: "失败", timeout: "超时", available: "可用",
  associate: "加入 Conversation", associated: "打开 Conversation", nudgeDisabled: "Nudge 投递已关闭",
  hrReviewRequirements: "请选择总体评分，并在经理评语中填写 20 至 2,000 个字符。",
  hrReviewComments: "经理评语需填写 20 至 2,000 个字符。首尾空格不计入最低字数。",
  hrReviewRating: "请选择总体评分。",
});
let locale = localStorage.getItem("locale") === "zh-CN" ? "zh-CN" : "en";
let conversation;
let defaultAgent = "";
let busy = false;
let initialized = false;
const taskRows = new Map();
let viewId;
let viewAssistant;
let lifecycleQueue = Promise.resolve();
let welcomeText;
let notices;
let nudgeConnection;
let unreadNudges = 0;
let hostConfig;
let supportState;
let supportPoll;
let workPoll;
const surfaces = new Map();
const url = new URL(location.href);
let initialConversation = url.searchParams.get("conversation");
const initialAssistant = url.searchParams.get("assistant");
function fitVisibleViewport() {
  if (visualViewport) document.documentElement.style.setProperty("--visible-height", visualViewport.height + "px");
}
visualViewport?.addEventListener("resize", fitVisibleViewport);
fitVisibleViewport();

const t = (key) => words[locale][key];
const path = (suffix) => assistantPath(assistant.value, suffix);

function translate() {
  document.documentElement.lang = locale;
  localeButton.textContent = locale === "en" ? "中文" : "English";
  localeButton.lang = locale === "en" ? "zh-CN" : "en";
  for (const node of document.querySelectorAll("[data-label]")) node.textContent = t(node.dataset.label);
  message.placeholder = t("draft");
  message.setAttribute("aria-label", t("draft"));
  if (agent.options[0]) agent.options[0].textContent = t("auto");
  if (conversations.options[0]) conversations.options[0].textContent = t("select");
  welcome.textContent = welcomeText?.[locale] ?? "";
  welcome.hidden = !welcome.textContent;
  el("close").textContent = t(viewId ? "close" : "open");
  if (notices) renderNudges(notices);
  el("nudges").textContent = unreadNudges ? "Nudges · " + unreadNudges : "Nudges";
  if (supportState) renderSupport();
  for (const row of taskRows.values()) labelTask(row);
  if (!error.hidden) showError(new Error(error.dataset.detail));
}

function showError(cause) {
  error.dataset.detail = cause.message;
  error.textContent = t("error") + " · " + (t(cause.message) ?? cause.message);
  error.hidden = false;
}

function option(value, label) {
  return new Option(label, value);
}

function updateAvailability() {
  assistant.disabled = busy;
  conversations.disabled = busy;
  agent.disabled = busy || !initialized;
  send.disabled = busy || !initialized;
  reset.disabled = busy || !initialized;
}

function setConversation(value, turn) {
  conversation = value;
  if (value) url.searchParams.set("conversation", value);
  else url.searchParams.delete("conversation");
  if (assistant.value) url.searchParams.set("assistant", assistant.value);
  if (turn) url.searchParams.set("turn", turn);
  else url.searchParams.delete("turn");
  window.history.replaceState({}, "", url);
}

function clearConversation(updateUrl = true) {
  conversation = undefined;
  if (updateUrl) setConversation(undefined);
  conversations.value = "";
  clearSurfaces();
  el("work").hidden = true;
  el("work").open = false;
  clearTimeout(workPoll);
  supportState = undefined;
  clearTimeout(supportPoll);
  el("support").hidden = true;
  history.replaceChildren();
  tasks.replaceChildren();
  taskRows.clear();
  error.hidden = true;
  const blank = document.createElement("p");
  blank.dataset.label = "empty";
  blank.textContent = t("empty");
  history.append(blank);
}

function lifecycle(event) {
  if (!viewId) return Promise.resolve();
  const id = viewId;
  const target = viewAssistant;
  const context = event === "chat.closed" ? {} : { locale, page: "/demo", productCode: "oc-demo" };
  lifecycleQueue = lifecycleQueue.catch(() => {}).then(async () => {
    const receipt = await api(assistantPath(target, "/lifecycle"), { key: crypto.randomUUID(),
      keepalive: event === "chat.closed",
      body: { event, view_id: id, context } });
    if (id === viewId && event === "chat.opened") {
      welcomeText = receipt.welcome;
      translate();
    }
    window.dispatchEvent(new CustomEvent("oc-demo:lifecycle", { detail: receipt }));
    return receipt;
  });
  return lifecycleQueue;
}

function closeView() {
  const result = lifecycle("chat.closed");
  viewId = undefined;
  welcomeText = undefined;
  translate();
  return result;
}

function openView() {
  viewId = crypto.randomUUID();
  viewAssistant = assistant.value;
  translate();
  return lifecycle("chat.opened");
}

async function listConversations() {
  const result = await api(path("/conversations"));
  conversations.replaceChildren(option("", t("select")), ...result.conversations.map((item) =>
    option(item.conversationId, item.title || item.conversationId)));
  conversations.value = conversation ?? "";
}

function renderHistory(messages) {
  clearSurfaces();
  history.replaceChildren();
  for (const item of [...messages].sort((left, right) => left.sequenceNo - right.sequenceNo)) {
    const article = addMessage(item.role, "");
    article.dataset.message = item.messageId;
    appendMessageBody(article, item);
  }
  history.scrollTop = history.scrollHeight;
}

function isTextBlock(block) {
  return block.block_type === "text" || block.block_type === "markdown";
}

function appendMessageBody(article, item) {
  const blocks = item.blocks ?? [];
  // OC's message-level content can include serialized structured blocks.
  const text = blocks.length ? blocks.filter(isTextBlock).map((block) => block.content).join("\n") : item.content;
  if (text) article.append(text);
  for (const block of blocks) {
    if (block.block_type === "structured" && block.data?.agent_ui) renderSurface(article, block);
  }
}

function clearSurfaces() {
  for (const surface of surfaces.values()) surface.unmount?.();
  surfaces.clear();
}

function confirmAction(label = "confirmAction") {
  const dialog = el("action-confirm");
  if (dialog.open) return Promise.resolve(false);
  dialog.querySelector("p").textContent = t(label);
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close",
    () => resolve(dialog.returnValue === "confirm"), { once: true }));
}

function reviewInputError(event) {
  const { rating, comments } = event.message.action.context ?? {};
  if (typeof comments !== "string" || comments.trim().length < 20 || comments.length > 2000) {
    return "hrReviewComments";
  }
  if (!Array.isArray(rating) || (typeof rating[0] !== "string" && typeof rating[0] !== "number") || !/^[1-5]$/.test(rating[0])) {
    return "hrReviewRating";
  }
}

async function renderSurface(article, { data }) {
  const node = document.createElement("div");
  node.className = "surface";
  node.dataset.action = data.action_id;
  article.append(node);
  const target = assistant.value;
  const scopedConversation = conversation;
  const state = { key: undefined, payload: undefined };
  surfaces.set(node, state);
  try {
    if (!hostConfig.agentUiHost) throw new Error("surfaceUnavailable");
    const { mountSurface } = await import("./agent-ui.jsx");
    if (!node.isConnected) return;
    const closed = data.action_status !== "ready";
    const review = !closed && data.contract === "oc2.hr_review.submit@1";
    const hint = document.createElement("p");
    if (review) {
      hint.className = "surface-hint";
      hint.dataset.label = "hrReviewRequirements";
      hint.textContent = t(hint.dataset.label);
      node.before(hint);
    }
    const feedback = document.createElement("p");
    feedback.className = "surface-feedback";
    feedback.setAttribute("role", "alert");
    feedback.hidden = true;
    if (review) node.after(feedback);
    state.unmount = mountSurface(node, {
      host: hostConfig.agentUiHost, surface: data.agent_ui, closed, locale,
      title: data.display?.title ?? "AgentUI",
      fallback: t("surfaceUnavailable"),
      onAction: closed ? undefined : async (event) => {
        if (busy || conversation !== scopedConversation) return;
        if (review) {
          const issue = reviewInputError(event);
          feedback.hidden = !issue;
          if (issue) {
            feedback.dataset.label = issue;
            feedback.textContent = t(issue);
            feedback.scrollIntoView({ block: "nearest" });
            return;
          }
        }
        if (!await confirmAction() || busy || conversation !== scopedConversation) return;
        busy = true;
        updateAvailability();
        const body = { agent_ui_event: event };
        const payload = JSON.stringify(body);
        if (state.payload !== payload) {
          state.payload = payload;
          state.key = crypto.randomUUID();
        }
        try {
          const endpoint = assistantPath(target, "/actions/" + encodeURIComponent(data.action_id));
          const result = await api(endpoint, { key: state.key, body });
          window.dispatchEvent(new CustomEvent("oc-demo:action", { detail: result }));
          await readHistory();
          await refreshTasks();
        } catch (cause) { showError(cause); }
        finally {
          busy = false;
          updateAvailability();
        }
      },
    });
  } catch {
    node.textContent = t("surfaceUnavailable");
  }
}

async function readHistory() {
  const result = await api(path("/conversations/" + conversation + "/messages"));
  renderHistory(result.messages);
}

async function restoreTurn(turn, reply) {
  const endpoint = path("/conversations/" + conversation + "/turns/" + turn);
  for (let attempt = 0; attempt < 8; attempt++) {
    const receipt = await api(endpoint);
    if (receipt.status !== "pending") {
      setConversation(conversation);
      if (reply) {
        const messages = receipt.messages.filter((item) => item.role === "assistant");
        reply.replaceChildren();
        for (const [index, item] of messages.entries()) {
          if (index) reply.append("\n");
          appendMessageBody(reply, item);
        }
        reply.dataset.recovery = receipt.status;
        reply.dataset.turn = turn;
        reply.dataset.conversation = conversation;
      } else await readHistory();
      await refreshTasks();
      await listConversations();
      if (receipt.status === "failed") throw new Error(receipt.diagnostics?.code ?? "unconfirmed");
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
  }
  throw new Error("unconfirmed");
}

async function restoreConversation(id, turn) {
  setConversation(id, turn);
  const selection = await api(path("/conversations/" + conversation + "/agent-selection"));
  agent.value = selection.selected_agent_id ?? "";
  if (turn) await restoreTurn(turn);
  else {
    await readHistory();
    await refreshTasks();
  }
  conversations.value = id;
}

async function selectAssistant() {
  busy = true;
  initialized = false;
  updateAvailability();
  clearConversation(!initialConversation);
  try {
    if (viewId) closeView().catch(() => {});
    nudgeConnection?.abort();
    notices = undefined;
    unreadNudges = 0;
    inbox.hidden = true;
    const result = await api(path("/capabilities"));
    agent.replaceChildren(option("", t("auto")), ...result.capabilities
      .filter((item) => item.type === "agent" && item.enabled)
      .map((item) => option(item.id, item.name)));
    defaultAgent = result.default_agent_id ?? "";
    agent.value = defaultAgent;
    await listConversations();
    if (initialConversation) {
      const id = initialConversation;
      initialConversation = undefined;
      const turn = initialTurn;
      initialTurn = undefined;
      await restoreConversation(id, turn);
    }
    openView().catch(() => {});
    initialized = true;
    startNudgeStream();
  } catch (cause) {
    showError(cause);
  } finally {
    busy = false;
    updateAvailability();
  }
}

function addMessage(role, text) {
  history.querySelector('[data-label="empty"]')?.remove();
  const article = document.createElement("article");
  article.className = role;
  article.textContent = text;
  history.append(article);
  return article;
}

function labelTask(row) {
  row.title.textContent = [t("task"), row.name, t(row.state) ?? row.state].filter(Boolean).join(" · ");
}

function updateTask({ task_id: id, state, capability }) {
  if (!id) return;
  if (!taskRows.has(id)) {
    const details = document.createElement("details");
    const title = document.createElement("summary");
    const content = document.createElement("div");
    details.append(title, content);
    tasks.append(details);
    taskRows.set(id, { title, content, details });
  }
  const row = taskRows.get(id);
  row.name = capability?.name ?? row.name;
  row.state = state;
  labelTask(row);
  row.content.textContent = id;
}

async function refreshTasks() {
  const state = await api(path("/conversations/" + conversation + "/work-state"));
  const current = [state.current_task, ...(state.suspended_tasks ?? [])].filter(Boolean);
  for (const [id, row] of taskRows) {
    if (!current.some((task) => task.task_id === id)) {
      row.details.remove();
      taskRows.delete(id);
    }
  }
  for (const task of current) {
    updateTask(task);
    tasks.append(taskRows.get(task.task_id).details);
  }
  el("work").hidden = false;
  if (el("work").open) await renderWork(state);
  if (hostConfig.support) await readSupport();
}

const conversationPath = (suffix) => path("/conversations/" + conversation + suffix);

function command(container, label, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = t(label);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try { await action(); }
    catch (cause) { showError(cause); }
    finally { button.disabled = false; }
  });
  container.append(button);
}

function statusLine(container, text) {
  const span = document.createElement("div");
  span.textContent = text;
  container.append(span);
  return span;
}

async function renderWork(state) {
  const currentConversation = conversation;
  const [runs, local] = await Promise.all([
    api(conversationPath("/workflow-runs")),
    api(conversationPath("/local-form-tasks")),
  ]);
  if (conversation !== currentConversation || !el("work").open) return;
  const content = el("work-content");
  content.replaceChildren();
  if (!runs.length) statusLine(content, t("noWorkflow"));
  for (const run of runs) {
    statusLine(content, ["Workflow", run.capabilityId, run.providerState, run.taskState, run.checkOutcome,
      run.stopOutcome === "NOT_REQUESTED" ? null : run.stopOutcome].filter(Boolean).join(" · "));
    for (const [allowed, label, operation] of [[run.canRefresh, "check", "refresh"], [run.canStop, "stop", "stop"]]) {
      if (allowed) command(content, label, async () => {
        if (operation === "stop" && !await confirmAction("stop")) return;
        await api(conversationPath("/workflow-runs/" + run.operationId + "/" + operation), { body: {} });
        await refreshTasks();
      });
    }
  }
  for (const item of local) {
    statusLine(content, ["Task", item.contractId, t(item.control.state) ?? item.control.state].join(" · "));
    if (item.control.canEnd) command(content, "stop", async () => {
      if (!await confirmAction("stop")) return;
      await api(path("/actions/" + item.actionId + "/local-task"), {
        key: crypto.randomUUID(), body: { revision:item.control.revision, confirm:true },
      });
      await refreshTasks();
      await readHistory();
    });
  }
  const plan = state.active_plan ?? state.paused_plan;
  if (plan) {
    statusLine(content, ["Plan", plan.status ?? plan.state ?? plan.plan_state, plan.active_step_ref].filter(Boolean).join(" · "));
    if (plan.boundary_pause?.available && !plan.boundary_pause?.requested) command(content, "pause", async () => {
      await api(conversationPath("/plans/" + plan.plan_instance_id + "/pause-after-step"), {
        key: crypto.randomUUID(), body: { stepId:plan.active_step_ref, planVersion:plan.plan_version },
      });
      await refreshTasks();
    });
    if (state.paused_plan) command(content, "resume", () => planCommand(plan, "resume"));
    command(content, "endPlan", async () => {
      if (await confirmAction("endPlan")) await planCommand(plan, "end");
    });
  }
  for (const terminal of state.terminal_plans ?? []) statusLine(content, "Plan · " + terminal.terminal_state);
}

async function planCommand(plan, type) {
  await api(path("/messages"), { key: crypto.randomUUID(), body: {
    message: t(type === "resume" ? "resume" : "endPlan"), conversation_id: conversation,
    control: { type, plan_instance_id: plan.plan_instance_id, plan_version: plan.plan_version },
  } });
  await readHistory();
  await refreshTasks();
}

el("work").addEventListener("toggle", () => {
  clearTimeout(workPoll);
  if (conversation && el("work").open) pollWork();
});

async function pollWork() {
  const currentConversation = conversation;
  try { await refreshTasks(); }
  catch (cause) { showError(cause); }
  if (conversation === currentConversation && el("work").open && busy) {
    workPoll = setTimeout(pollWork, 400);
  }
}

async function readSupport() {
  const id = conversation;
  const view = await api(conversationPath("/support"));
  if (id !== conversation) return;
  supportState = view;
  renderSupport();
  clearTimeout(supportPoll);
  if (view.phase === "connecting") supportPoll = setTimeout(() => readSupport().catch(showError), 350);
}

function renderSupport() {
  const section = el("support");
  section.hidden = !supportState.enabled;
  section.replaceChildren();
  if (!supportState.enabled) return;
  const phase = supportState.phase;
  statusLine(section, t("support") + " · " + (t(phase) ?? phase));
  const active = ["connecting", "connected"].includes(phase);
  command(section, active ? phase === "connecting" ? "cancel" : "endSupport" : "connect", async () => {
    const suffix = active ? "/" + supportState.handoffId + (phase === "connecting" ? "/cancel" : "/end") : "";
    await api(conversationPath("/support" + suffix), {
      body: {}, key: crypto.randomUUID(), ifMatch: active ? supportState.revision : undefined,
    });
    await readSupport();
  });
}

async function setConversationAgent() {
  const endpoint = path("/conversations/" + conversation + "/agent-selection");
  const current = await api(endpoint);
  const selected = agent.value || null;
  if (current.selected_agent_id === selected) return;
  await api(endpoint, { method: "PUT", key: crypto.randomUUID(), body: {
    selected_agent_id: selected, expected_selection_version: current.selection_version,
  } });
}

el("composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = message.value.trim();
  if (busy || !initialized || !text) return;
  busy = true;
  updateAvailability();
  error.hidden = true;
  if (supportState?.phase === "connected") {
    try {
      await api(conversationPath("/support/" + supportState.handoffId + "/messages"), {
        body:{message:text}, key:crypto.randomUUID(), ifMatch:supportState.revision,
      });
      message.value = "";
      await readHistory();
      await readSupport();
    } catch (cause) { showError(cause); }
    finally {
      busy = false;
      updateAvailability();
    }
    return;
  }
  const body = { message: text };
  if (conversation) body.conversation_id = conversation;
  else if (agent.value) body.selected_agent_id = agent.value;
  message.value = "";
  addMessage("user", text);
  const reply = addMessage("assistant", "");
  let complete = false;
  const blocks = new Map();
  let turn;
  let structured = false;
  try {
    if (conversation) await setConversationAgent();
    const response = await api(path("/messages/stream"), { body, key: crypto.randomUUID(), stream: true });
    for await (const { type, value } of frames(response.body)) {
      if (type === "message.started") {
        turn = value.turn_id;
        setConversation(value.conversation_id, turn);
        el("work").hidden = false;
        if (el("work").open) {
          clearTimeout(workPoll);
          pollWork();
        }
      }
      if (type === "progress.updated" && value.task) {
        updateTask(value.task);
      }
      if (type === "text.delta" && isTextBlock(value)) {
        reply.textContent += value.delta;
        reply.dataset.deltas = String(Number(reply.dataset.deltas ?? 0) + 1);
      }
      if (type === "block.created" && isTextBlock(value) && typeof value.content === "string") {
        blocks.set(value.block_id, value.content);
        reply.textContent = [...blocks.values()].join("\n");
      }
      if (type === "block.created" && value.block_type === "structured") structured = true;
      if (type === "message.completed") {
        complete = true;
        reply.dataset.trace = value.trace_id;
        reply.dataset.turn = value.turn_id;
        reply.dataset.conversation = value.conversation_id;
        setConversation(value.conversation_id);
      }
      if (type === "error") throw new Error(value.code ?? "Stream error");
      history.scrollTop = history.scrollHeight;
    }
    if (!complete) throw new Error("interrupted");
    await refreshTasks();
    await listConversations();
    if (structured) {
      const receipt = { ...reply.dataset };
      await readHistory();
      Object.assign(history.lastElementChild.dataset, receipt);
    }
  } catch (cause) {
    if (turn && !complete) {
      try { await restoreTurn(turn, reply); }
      catch (recoveryError) { showError(recoveryError); }
    } else {
      showError(cause);
      if (!turn) {
        message.value = text;
        reply.remove();
        history.lastElementChild?.remove();
      }
    }
  } finally {
    busy = false;
    updateAvailability();
  }
});

localeButton.addEventListener("click", () => {
  locale = locale === "en" ? "zh-CN" : "en";
  localStorage.setItem("locale", locale);
  translate();
  lifecycle("app.context_changed").catch(() => {});
});
el("close").addEventListener("click", async () => {
  try {
    if (viewId) await closeView();
    else await openView();
  } catch (cause) { showError(cause); }
});

async function loadNudges(scope = assistant.value, signal) {
  const result = await api(assistantPath(scope, "/nudges"), { signal });
  if (assistant.value !== scope || signal?.aborted) return;
  notices = result.nudges;
  unreadNudges = result.unread_count;
  el("nudges").textContent = unreadNudges ? "Nudges · " + unreadNudges : "Nudges";
  renderNudges(notices);
}

function startNudgeStream() {
  const controller = new AbortController();
  nudgeConnection = controller;
  const signal = controller.signal;
  const scope = assistant.value;
  const endpoint = assistantPath(scope, "/nudges/stream");
  async function listen() {
    while (!signal.aborted) {
      try {
        await loadNudges(scope, signal);
        const response = await api(endpoint, { stream: true, signal });
        for await (const {type} of frames(response.body)) {
          if (type === "nudge.available") {
            await loadNudges(scope, signal);
            window.dispatchEvent(new Event("oc-demo:nudge-refresh"));
          }
        }
      } catch (cause) {
        if (signal.aborted || ["HTTP 401", "HTTP 404", "HTTP 410"].includes(cause.message)) return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  listen();
}

async function openNudgeConversation(id, scope) {
  initialConversation = id;
  if (scope) assistant.value = scope;
  await selectAssistant();
}

function renderNudges(items) {
  inbox.replaceChildren();
  if (!items.length) inbox.textContent = t("noNudges");
  for (const item of items) {
    const row = document.createElement("div");
    const title = document.createElement("span");
    title.textContent = item.title;
    title.title = item.message;
    row.append(title);
    const action = item.action;
    const canStart = ["available", "opened"].includes(action?.status);
    if (canStart || !item.read_at) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = canStart ? (locale === "en" ? action.label_en : action.label_zh) : t("markRead");
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          const resource = "/nudges/" + encodeURIComponent(item.nudge_id);
          if (canStart) {
            const result = await api(path(resource + "/start"), { method: "POST" });
            if (result.status === "opened") {
              await openNudgeConversation(result.conversation_id, result.assistant_number);
              return;
            }
            throw new Error(result.status);
          }
          await api(path(resource + "/read"), { method: "POST", key: crypto.randomUUID() });
          await loadNudges();
        } catch (cause) { showError(cause); }
        finally { button.disabled = false; }
      });
      row.append(button);
    }
    if (!action) command(row, item.association ? "associated" : "associate", async () => {
      if (busy) return;
      if (item.association) {
        await openNudgeConversation(item.association.conversation_id);
      } else {
        const request = conversation ? {mode:"current", conversation_id:conversation} : {mode:"new"};
        const result = await api(path("/nudges/" + encodeURIComponent(item.nudge_id) + "/associate"), {
          body:request, key:crypto.randomUUID(),
        });
        await openNudgeConversation(result.conversation_id);
      }
    });
    inbox.append(row);
  }
}

el("nudges").addEventListener("click", async () => {
  inbox.hidden = !inbox.hidden;
  if (!inbox.hidden) {
    try { await loadNudges(); }
    catch (cause) { showError(cause); }
  }
});
conversations.addEventListener("change", async () => {
  const id = conversations.value;
  clearConversation();
  if (!id) return;
  busy = true;
  updateAvailability();
  try { await restoreConversation(id); }
  catch (cause) { showError(cause); }
  finally {
    busy = false;
    updateAvailability();
  }
});
reset.addEventListener("click", () => {
  clearConversation();
  agent.value = defaultAgent;
});
assistant.addEventListener("change", selectAssistant);
agent.addEventListener("change", async () => {
  if (busy || !conversation) return;
  busy = true;
  updateAvailability();
  try { await setConversationAgent(); }
  catch (cause) { showError(cause); }
  finally {
    busy = false;
    updateAvailability();
  }
});
let initialTurn = url.searchParams.get("turn");
translate();
clearConversation(!initialConversation);
updateAvailability();
async function discoverAssistants() {
  const result = await api("/api/v2/assistants");
  assistant.replaceChildren(...result.assistants.map((item) => option(item.number, item.name)));
  if (result.assistants.some((item) => item.number === initialAssistant)) assistant.value = initialAssistant;
  if (assistant.value) await selectAssistant();
}

const auth = el("host-auth");
auth.addEventListener("submit", async (event) => {
  event.preventDefault();
  const identity = el("identity");
  const password = identity.value;
  identity.value = "";
  try {
    if (hostConfig.directMock) setDirectIdentity(password);
    else await localLogin(el("username").value, password);
    await discoverAssistants();
    auth.hidden = true;
    error.hidden = true;
  } catch (cause) {
    setDirectIdentity(undefined);
    showError(cause);
  }
});
try {
  hostConfig = await api("/demo-config");
  if (hostConfig.mode === "bff") {
    try { await connectHostSession(hostConfig.apiBasePath); }
    catch (cause) {
      if (cause.message !== "HTTP 401") throw cause;
      await api("/host/session", { method: "POST" });
      await connectHostSession(hostConfig.apiBasePath);
    }
  }
  if (hostConfig.mode === "direct") {
    el("username-label").hidden = hostConfig.directMock;
    el("username").required = !hostConfig.directMock;
    el("identity-label").dataset.label = hostConfig.directMock ? "syntheticIdentity" : "password";
    translate();
    try { await api("/api/auth/me"); }
    catch (cause) { if (cause.message !== "HTTP 401") throw cause; }
  }
  await discoverAssistants();
} catch (cause) {
  if (hostConfig?.mode === "direct" && cause.message === "HTTP 401") auth.hidden = false;
  else showError(cause);
}
