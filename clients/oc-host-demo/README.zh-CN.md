# OC Host Demo

浏览器使用 React 和 Vite，Android 使用独立的 WebView 客户端。两端通过 Demo 网关调用 OC 的 Assistant API。

[English](README.md)

| 路径 | 用途 |
| --- | --- |
| [web/](web/) | React Assistant，包含聊天、会话历史和 AgentUI 表单。 |
| [android/](android/) | Android Activity、资源和独立的 WebView 前端 `android/client/`。 |
| [shared/](shared/) | 两端复用的 OC 会话传输和本地登录。 |
| [server.mjs](server.mjs) | Demo 网关，提供 React 的 `/` 和 WebView 的 `/android/`，同时代理 OC API。 |
| [vendor/](vendor/) | 本地分发的 `@aap/chat-ui` npm 包及独立 AgentUI Host。ChatUI 自带 `@aap/agent-ui`。 |
| [scripts/](scripts/) · [verify/](verify/) | 构建、联调和自动验证。 |

## 本地启动

下文命令均从本仓库的 `clients/oc-host-demo/` 执行。先运行 `npm ci`。启用 JDK 21、Node 24、Python 3、Git 和 rsync，指定本机的 OC checkout 并启动合成后端。

```sh
export OC_SOURCE=/path/to/OC2-team
scripts/oc-backend
```

在第二个终端启动 Demo 网关。这个基础网关默认监听 18850。

```sh
OC_FIXTURE_TOKEN=member-token node server.mjs
```

Vite 默认代理到端口 18860。使用上面的基础网关时，在第三个终端执行 `OC_DEMO_GATEWAY_PORT=18850 npm run dev` 并打开 [localhost:5173](http://localhost:5173/)。也可执行 `npm run build` 后直接打开网关的 [localhost:18850](http://localhost:18850/)。网关从 `dist/` 提供 React 构建结果。

要试用 AgentUI，在 [阶段 11 联调](#阶段-11-联调) 环境里点击 **试试 HR 评审表单** 再发送。Web 入口在 [App.jsx](web/src/App.jsx) 中加载 `@aap/chat-ui` 的聊天组件。Android WebView 通过 [agent-ui.jsx](android/client/agent-ui.jsx) 复用同一个包的结构化消息渲染，两端共享 [oc.mjs](shared/oc.mjs) 的会话传输。Host 地址优先使用 `VITE_AGENT_UI_HOST_URL`，其次使用网关的 `DEMO_AGENT_UI_HOST`。Host 的父页面来源需要包含实际打开的页面地址。

### Android WebView

Android 使用 SDK `android-37.0` 和 Build Tools `36.0.0`。从 Demo 目录运行以下命令。APK 启动时从网关加载 `/android/`，Android 的 Vite 构建结果位于 `.run/android-client/`。

```sh
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SERIAL=emulator-5554
scripts/android-build
"$ANDROID_HOME/platform-tools/adb" -s "$ANDROID_SERIAL" install -r .run/android/oc-demo.apk
"$ANDROID_HOME/platform-tools/adb" -s "$ANDROID_SERIAL" reverse tcp:18850 tcp:18850
"$ANDROID_HOME/platform-tools/adb" -s "$ANDROID_SERIAL" shell am start -n dev.oc.demo/.DemoActivity
node verify/android.mjs
```

只修改 WebView 页面时，可运行 `npm run build:android` 后重新打开 Android 应用。

## 用真实 LLM 测试普通聊天

设置 `OC_DEMO_LIVE_LLM=1` 后，OC 的 `general.strong` 会使用指定模型。下面用独立的内存数据库、合成账号和端口启动 Web 测试入口。

在第一个终端启用 JDK 21，填入支持 OpenAI Chat Completions 流式响应的供应商 API Base URL 和模型 ID。URL 填到供应商的 API 前缀，例如 `https://provider.example/v1`，OC 会追加 `/chat/completions`。示例从 macOS 登录钥匙串读取密钥，请按你的配置替换对应值。

```sh
export OC_SOURCE=/path/to/OC2-team
export OC_REVISION=4410dab40b54df4d887f6e8b30068f3f5fdd2874
export OC2_MODEL_EXTERNAL_GENERAL_KIND=openai-compatible
export OC2_MODEL_EXTERNAL_GENERAL_ENDPOINT='https://provider.example/v1'
export OC2_MODEL_GENERAL_STRONG_MODEL='provider-model-id'
set +x
OC2_MODEL_EXTERNAL_GENERAL_API_KEY="$(/usr/bin/security find-generic-password -a oc-demo -s oc-demo-llm -w)" \
  OC_DEMO_LIVE_LLM=1 OC_API_PORT=18944 OC_MANAGEMENT_PORT=18945 scripts/oc-backend
```

在第二个终端启动网关。

```sh
OC_API_ORIGIN=http://127.0.0.1:18944 DEMO_MODE=bff OC_FIXTURE_TOKEN=admin-token \
  OC_BFF_ADAPTER=./.run/oc-4410dab4/frontend/oc/server/hostSessionBff.mjs \
  DEMO_PORT=18946 node server.mjs
```

打开 [LLM 测试入口](http://localhost:18946)，新建聊天，在输入框旁选 **General Chat**，发送一条合成测试消息并查看流式回复。供应商密钥仅注入 OC 后端。自动路由和远程 Agent 使用原有的合成配置。

## 阶段 11 联调

在 Demo 目录执行以下命令。需要 Docker 和 Chrome，配套的 AgentUI Host 已放在 `vendor/agent-ui-host/`。数据库只用于合成数据。再次播种时给 `OC_DEMO_PG_DATABASE` 指定一个新建库。

```sh
npm ci
npm run build
npm run build:android
docker run -d --name oc-demo-postgres -p 127.0.0.1:18853:5432 \
  -e POSTGRES_USER=demo -e POSTGRES_PASSWORD=demo-local -e POSTGRES_DB=oc_demo_bff postgres:16-alpine
export OC_SOURCE=/path/to/OC2-team
export AGENT_UI_RELEASE="$PWD/vendor/agent-ui-host"
scripts/oc-acceptance
```

分别在其他终端启动 AgentUI Host 和各入口。BFF 使用 OC 已提交的 `createHostSessionBff`。Demo 会话绑定自用合成账号，浏览器仅收到 HttpOnly Host Cookie、CSRF 和 Tenant。Direct 使用 OC 本地密码交换和 OC 会话。React 和 Android 各自支持这两种接入方式。

```sh
npm run host

OC_API_ORIGIN=http://127.0.0.1:18881 DEMO_MODE=bff OC_FIXTURE_TOKEN=admin-token \
  DEMO_AGENT_UI_HOST=http://127.0.0.1:4184 DEMO_PORT=18860 node server.mjs

OC_API_ORIGIN=http://127.0.0.1:18881 DEMO_MODE=bff OC_FIXTURE_TOKEN=member-token \
  DEMO_SUPPORT=1 DEMO_BFF_ASSISTANTS=10000001 DEMO_PORT=18865 node server.mjs

OC_API_ORIGIN=http://127.0.0.1:18881 DEMO_MODE=bff OC_FIXTURE_TOKEN=admin-token \
  DEMO_PORT=18879 node server.mjs

OC_API_ORIGIN=http://127.0.0.1:18881 DEMO_MODE=bff OC_FIXTURE_TOKEN=member-token \
  DEMO_SESSION_AGE_MS=2500 DEMO_BFF_ASSISTANTS=10000001 DEMO_PORT=18883 node server.mjs

OC_API_ORIGIN=http://127.0.0.1:18881 DEMO_MODE=direct DEMO_DIRECT_MOCK=1 \
  DEMO_PORT=18861 node server.mjs
```

用 `http://localhost:18860` 打开 BFF Demo。Android 运行 `node verify/android-journeys.mjs`，脚本设置本机端口转发。先运行 `node verify/agent-ui.mjs`，在 `.run/reports/stage11-agent-ui.json` 生成 Nudge 记录，再运行 Android 旅程验证同一 Nudge 重开和独立 HR Action。

```sh
npm test
DEMO_WEB_ORIGIN=http://localhost:18860 node verify/web.mjs
node verify/android-client.mjs
node verify/bff.mjs
node verify/agent-ui.mjs
node verify/support-plan.mjs
DEMO_NUDGE_OC_ORIGIN=http://127.0.0.1:18881 node verify/nudge.mjs
node verify/android-journeys.mjs
```

### Direct 密码登录

使用第二套 OC 进程为同一个隔离数据库设置合成账号 `admin` 的测试密码。命令会在终端交互读取两次密码，看到 `PASSWORD_RESET` 后按 Ctrl-C 退出。保存相同测试密码到权限为 600 的 `.run/direct-password` 以便运行自动验证。

```sh
OC_REVISION=4410dab40b54df4d887f6e8b30068f3f5fdd2874 OC_API_PORT=18874 OC_MANAGEMENT_PORT=18875 \
  OC_DEMO_PG_PORT=18853 OC_DEMO_PG_DATABASE=oc_demo_bff scripts/oc-backend \
  --oc2.e2e.nudge-fixtures.enabled=false --oc2.identity.local-password-command.enabled=true

OC_API_ORIGIN=http://127.0.0.1:18881 DEMO_MODE=direct DEMO_PORT=18876 node server.mjs

node verify/direct-login.mjs
node verify/direct-login.mjs --android
```

Android 命令在已安装 Demo APK 的模拟器中打开同一 Direct 入口并保存设备截图。可用 `ANDROID_SERIAL` 指定设备，或用 `DEMO_LOCAL_LOGIN_ORIGIN` 指定 `http://localhost:<端口>`。

### Workflow 运行、查询和取消

从 OC 提交 `76885e22` 准备编译输出。Workflow 网关使用阶段 11 准备的 `4410dab4` BFF Adapter。以下命令将自用合成 Workflow 注册、发布并绑定到独立 PostgreSQL 库，通过实际 OC Dify Workflow Adapter 访问本机合成供应商。

```sh
OC_REVISION=76885e22831e9a29dab263675ea53e1e8d497e4a OC_API_PORT=18863 OC_MANAGEMENT_PORT=18864 \
  scripts/oc-backend
```

后端启动后可停止这一进程。启动下面的三个服务时，每组命令使用各自终端。

```sh
node verify/workflow/provider.mjs

docker exec oc-demo-postgres createdb -U demo oc_demo_workflow
scripts/oc-workflow seed
scripts/oc-workflow configure

OC_API_ORIGIN=http://127.0.0.1:18867 DEMO_MODE=bff OC_FIXTURE_TOKEN=workflow-token \
  OC_BFF_ADAPTER=./.run/oc-4410dab4/frontend/oc/server/hostSessionBff.mjs \
  DEMO_BFF_ASSISTANTS=10000002 DEMO_PORT=18869 node server.mjs

node verify/workflow.mjs
node verify/workflow-completed.mjs
```

`configure` 输出 Workflow Assistant 号码后继续提供服务。以后使用同一库可执行 `scripts/oc-workflow serve`。端口占用时调整对应的环境变量及测试入口。冻结参考可从 `.run/oc-c6d38d2e/docs/ui/v4-reference` 通过 `python3 -m http.server 18852 --bind 127.0.0.1` 提供给 `node verify/reference.mjs`。

### 外部 Dify Workflow 验收

使用已授权的 Dify Cloud 测试 App **OC Framework Test Workflow**。App 接收 `payload_json`，终态返回对象 `outputs.result`。本地兼容桥把该对象的 `summary` 映射到 OC 支持的字符串输出。桥绑定回环地址，实际运行与查询由 Dify 完成。

在各自终端启动兼容桥和 OC 后端。OC 后端从 macOS 登录钥匙串获取专用测试密钥。

```sh
OCD_DIFY_WORKFLOW_API_BASE=https://api.dify.ai/v1 node verify/workflow/dify-bridge.mjs
```

```sh
docker exec oc-demo-postgres createdb -U demo oc_demo_workflow_external
export OC_DEMO_PG_DATABASE=oc_demo_workflow_external
export OC_API_PORT=18895 OC_MANAGEMENT_PORT=18896
export OCD_DIFY_WORKFLOW_API_BASE=https://api.dify.ai/v1 OCD_DIFY_WORKFLOW_BRIDGE_PORT=18894
set +x
OCD_DIFY_WORKFLOW_API_KEY="$(/usr/bin/security find-generic-password -a oc-demo -s oc-demo-dify-workflow -w)" \
  scripts/oc-workflow seed
OCD_DIFY_WORKFLOW_API_KEY="$(/usr/bin/security find-generic-password -a oc-demo -s oc-demo-dify-workflow -w)" \
  scripts/oc-workflow configure
```

启动 BFF 网关。使用 `configure` 输出的 Assistant 号码。

```sh
OC_API_ORIGIN=http://127.0.0.1:18895 DEMO_MODE=bff OC_FIXTURE_TOKEN=workflow-token \
  OC_BFF_ADAPTER=./.run/oc-4410dab4/frontend/oc/server/hostSessionBff.mjs \
  DEMO_BFF_ASSISTANTS=10000002 DEMO_PORT=18897 node server.mjs
```

```sh
export DEMO_WORKFLOW_ORIGIN=http://localhost:18897
export DEMO_WORKFLOW_EXPECTED_REPLY='Synthetic workflow completed; no external effects'
export DEMO_WORKFLOW_MESSAGE='{"message":"Review the synthetic contract OC Demo 001."}'
node verify/workflow-completed.mjs
node verify/workflow-completed.mjs --android
```

两个命令分别在桌面浏览器和 Android 模拟器运行 WebView 客户端，验证流回复、刷新恢复、Workflow 和 Task 终态及显式查询。回执与截图保存到 `.run/reports/`。

### Web BFF Host 就绪

使用单独的测试数据库启动已验证的 OC `3fa05931`。就绪探测的测试 Cookie 和验证密钥由启动脚本生成，存放在 `.run/host-readiness-18892`。

```sh
docker exec oc-demo-postgres createdb -U demo oc_demo_host_readiness
scripts/oc-host-readiness
```

分别在其他终端启动隔离 AgentUI Host 和 Demo 网关。

```sh
AGENT_UI_HOST_PORT=18893 AGENT_UI_PARENT_ORIGINS=http://localhost:18892 \
  node "$AGENT_UI_RELEASE/serve-host.mjs"

OC_API_ORIGIN=http://127.0.0.1:18890 DEMO_MODE=bff OC_FIXTURE_TOKEN=member-token \
  DEMO_AGENT_UI_HOST=http://127.0.0.1:18893 DEMO_PORT=18892 \
  OC_BFF_ADAPTER=./.run/oc-3fa05931/frontend/oc/server/hostSessionBff.mjs \
  DEMO_HOST_PROBE_PROFILE=.run/host-readiness-18892/profiles.json \
  DEMO_HOST_PROBE_ASSETS=.run/host-readiness-18892 node server.mjs

node verify/host-readiness.mjs
```

脚本通过 OC Management API 保存和验证 Host，重新读取 Ready 状态，并在同一 Demo 入口验证浏览器聊天。

## 依赖版本和验收记录

| 场景 | OC 后端提交 | BFF Adapter 提交 |
| --- | --- | --- |
| 本地 Fixture | `c6d38d2e` | |
| 阶段 11、Direct、真实 LLM | `4410dab4` | BFF 模式使用 `4410dab4` |
| 合成和外部 Dify Workflow | `76885e22` | `4410dab4` |
| Web BFF Host 就绪 | `3fa05931` | `3fa05931` |

验证生成的报告和截图默认写到 `.run/reports/`。迁入来源为 `oc_demo` 的 `2928e21`，历史验收记录保存在原仓库的 `evidence/`。
