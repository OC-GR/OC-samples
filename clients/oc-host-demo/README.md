# OC Host Demo

A React Web client and a separate Android WebView client call OC's Assistant APIs through the same local gateway. [中文启动与联调说明](README.zh-CN.md)

| Path | Role |
| --- | --- |
| [`web/`](web/) | React chat, conversation history, and AgentUI forms. |
| [`android/`](android/) | Android Activity and the independent frontend in `android/client/`. |
| [`shared/`](shared/) | OC Assistant transport and local login used by both clients. |
| [`server.mjs`](server.mjs) | Gateway and API proxy. Serves Web at `/` and WebView at `/android/`. |
| [`vendor/`](vendor/) | Paired `@aap/chat-ui` tarball and AgentUI Host release. |
| [`scripts/`](scripts/) · [`verify/`](verify/) | Local builds and OC integration checks. |

## Run Web locally

Start in `clients/oc-host-demo/` with Node 24, JDK 21, Python 3, Git, and rsync. Set `OC_SOURCE` to your local `OC2-team` Git checkout. The backend script builds its pinned OC revision and starts a local fixture with synthetic data.

```sh
npm ci
export OC_SOURCE=/path/to/OC2-team
scripts/oc-backend
```

From a second terminal in the Demo directory, start the gateway.

```sh
OC_FIXTURE_TOKEN=member-token node server.mjs
```

From a third terminal, start Vite and open [localhost:5173](http://localhost:5173/). For a built preview, run `npm run build` and open [localhost:18850](http://localhost:18850/).

```sh
OC_DEMO_GATEWAY_PORT=18850 npm run dev
```

The BFF integration runs the AgentUI Host separately. Use **试试 HR 评审表单** in a new conversation to try the synthetic review. [Backend, gateway, and Host setup](README.zh-CN.md#阶段-11-联调)

## Run Android

Run `scripts/android-build` with JDK 21, Android SDK `android-37.0`, and Build Tools `36.0.0`. It builds the WebView frontend and writes the APK to `.run/android/oc-demo.apk`. The WebView loads the gateway's `/android/` route. [Install and verify](README.zh-CN.md#android-webview)

Run `npm test` for the transport tests. Integration screenshots and reports are written to `.run/reports/`. The Demo was imported from `oc_demo` at `2928e21`, where the historical acceptance records are kept.
