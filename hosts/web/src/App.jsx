import { useEffect, useState } from "react";
import { AssistantChat } from "@aap/chat-ui";
import "@aap/chat-ui/styles.css";
import { transport } from "../../shared/oc.mjs";
import { assistants, configuration, connect, signIn } from "./assistantApi.js";

const reviewAgent = "agent.hr_review_fixture";

function validateAction(data, event) {
  if (data.contract !== "oc2.hr_review.submit@1") return "";
  const { rating, comments } = event.message.action.context ?? {};
  if (typeof comments !== "string" || comments.trim().length < 20 || comments.length > 2000) {
    return "评语需填写 20 至 2,000 个字符，首尾空格不计入最低字数。";
  }
  if (!Array.isArray(rating) || !/^[1-5]$/.test(String(rating[0]))) return "请选择总体评分。";
  return "";
}

export default function App() {
  const [options, setOptions] = useState([]);
  const [assistant, setAssistant] = useState("");
  const [initialConversation, setInitialConversation] = useState("");
  const [error, setError] = useState("");
  const [loginConfig, setLoginConfig] = useState(null);
  const [hostUrl, setHostUrl] = useState(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const config = await configuration();
      if (active) setHostUrl(import.meta.env.VITE_AGENT_UI_HOST_URL ?? config.agentUiHost);
      if (config.mode === "bff") await connect(config.apiBasePath);
      try {
        const items = await assistants();
        if (active) showAssistants(items);
      } catch (cause) {
        if (config.mode !== "direct" || cause.message !== "HTTP 401") throw cause;
        if (active) setLoginConfig(config);
      }
    }
    load().catch((cause) => {
      if (active) setError("连接 OC 失败。请检查本地 Demo 网关后重试（" + cause.message + "）。");
    });
    return () => { active = false; };
  }, []);

  function showAssistants(items) {
    const query = new URLSearchParams(location.search);
    const requested = query.get("assistant");
    if (items.some((item) => item.number === requested)) setInitialConversation(query.get("conversation") ?? "");
    setOptions(items);
    setAssistant(items.find((item) => item.number === requested)?.number ?? items[0]?.number ?? "");
    if (items.length === 0) setError("当前账号没有可用的 Assistant。");
  }

  async function submitLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    form.reset();
    setSigningIn(true);
    setError("");
    try {
      showAssistants(await signIn(loginConfig, values.get("username"), values.get("password")));
      setLoginConfig(null);
    } catch (cause) {
      setError("登录失败（" + cause.message + "）。");
    } finally {
      setSigningIn(false);
    }
  }

  function changeAssistant(event) {
    const number = event.target.value;
    history.replaceState(null, "", "?assistant=" + encodeURIComponent(number));
    setInitialConversation("");
    setAssistant(number);
  }

  return (
    <main>
      <header className="app-header">
        <h1>OC Assistant</h1>
        {assistant && (
          <label>Assistant
            <select aria-label="Assistant" value={assistant} onChange={changeAssistant}>
              {options.map((item) => <option key={item.number} value={item.number}>{item.name}</option>)}
            </select>
          </label>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {loginConfig && (
        <form className="sign-in" onSubmit={submitLogin}>
          {!loginConfig.directMock &&
            <label>用户名<input name="username" autoComplete="username" required /></label>}
          <label>{loginConfig.directMock ? "示例身份" : "密码"}
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button type="submit" disabled={signingIn}>登录</button>
        </form>
      )}
      {assistant && <AssistantChat assistantNumber={assistant} transport={transport}
        agentUiHostUrl={hostUrl} initialConversationId={initialConversation}
        onConversationChange={(conversation) => {
          const query = new URLSearchParams(location.search);
          query.set("assistant", assistant);
          if (conversation) query.set("conversation", conversation);
          else query.delete("conversation");
          history.replaceState(null, "", "?" + query);
        }}
        validateAction={validateAction}
        renderEmptyActions={({ agents, disabled, prepareMessage }) =>
          agents.some((item) => item.id === reviewAgent) && (
            <button type="button" disabled={disabled}
              onClick={() => prepareMessage("Start a synthetic performance review", reviewAgent)}>
              试试 HR 评审表单
            </button>
          )}
      />}
      {!assistant && !loginConfig && !error && <p role="status">正在连接 OC…</p>}
    </main>
  );
}
