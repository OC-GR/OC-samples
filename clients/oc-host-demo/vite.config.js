import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const gatewayPort = process.env.OC_DEMO_GATEWAY_PORT ?? "18860";
const gateway = new URL("http://localhost:" + gatewayPort);
const gatewayOptions = {
  target: "http://127.0.0.1:" + gatewayPort,
  headers: { host: gateway.host },
  configure(proxy) {
    proxy.on("proxyReq", (outgoing, incoming) => {
      // The Demo BFF checks its own origin. Translate only same-origin requests.
      if (incoming.headers.origin === `http://${incoming.headers.host}`) {
        outgoing.setHeader("origin", gateway.origin);
      }
    });
  },
};
const proxy = Object.fromEntries(
  ["/demo-config", "/host/session", "/oc-bff", "/api"].map((path) => [path, gatewayOptions]),
);

export default defineConfig({
  root: fileURLToPath(new URL("./web", import.meta.url)),
  envDir: fileURLToPath(new URL(".", import.meta.url)),
  build: { outDir: "../dist", emptyOutDir: true },
  plugins: [react()],
  server: { host: "localhost", port: 5173, strictPort: true, proxy },
  preview: { host: "localhost", port: 4173, strictPort: true, proxy },
});
