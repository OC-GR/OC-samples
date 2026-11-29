import { createServer, request } from "node:http";
import { readFile } from "node:fs/promises";
import { pipeline, Readable } from "node:stream";
import { randomUUID } from "node:crypto";

const port = Number(process.env.DEMO_PORT ?? 18850);
const upstream = new URL(process.env.OC_API_ORIGIN ?? "http://127.0.0.1:18848");
const fixtureToken = process.env.OC_FIXTURE_TOKEN;
const mode = process.env.DEMO_MODE ?? "fixture";
const agentUiHost = process.env.DEMO_AGENT_UI_HOST ?? null;
const support = process.env.DEMO_SUPPORT === "1";
const directMock = process.env.DEMO_DIRECT_MOCK === "1";
const sessions = new Map();
const sessionAge = Number(process.env.DEMO_SESSION_AGE_MS ?? 30 * 60 * 1000);
const prefix = "/oc-bff";
const assistantNumbers = (process.env.DEMO_BFF_ASSISTANTS ?? "10000001,10000003").split(",");
if (!["fixture", "direct", "bff"].includes(mode) || mode === "bff" && !fixtureToken) {
  throw new Error("Select fixture, direct or bff with a synthetic OC identity");
}
if (upstream.hostname !== "127.0.0.1" || upstream.protocol !== "http:" || upstream.origin + "/" !== upstream.href) {
  throw new Error("OC_API_ORIGIN must be a loopback HTTP origin");
}
const parentOrigin = "http://localhost:" + port;
const cookieName = "oc_demo_host_" + port;
const probeFile = process.env.DEMO_HOST_PROBE_PROFILE;
const readinessProfile = mode === "bff" && probeFile
  ? JSON.parse(await readFile(probeFile, "utf8")).find(profile => profile.origin === parentOrigin) : null;
const probeAssets = process.env.DEMO_HOST_PROBE_ASSETS;
const readinessRoute = /^\/oc-bff\/api\/v2\/assistants\/[1-9]\d{7}\/host-readiness\/[a-f0-9]{64}\/[a-f0-9-]{36}$/;
const readinessSession = readinessProfile && {
  token: fixtureToken, csrf: randomUUID(), tenantId: readinessProfile.tenantId,
};
const bff = mode === "bff" ? (await import(process.env.OC_BFF_ADAPTER ??
  "./.run/oc-4410dab4/frontend/oc/server/hostSessionBff.mjs")).createHostSessionBff({
  parentOrigin, apiOrigin: upstream.origin, prefix, assistantNumbers,
  resolveSession(request) {
    const cookies = request.headers.get("cookie")?.split("; ") ?? [];
    if (readinessProfile && request.method === "GET" && readinessRoute.test(new URL(request.url).pathname) &&
        cookies.includes(readinessProfile.cookie)) return readinessSession;
    const id = cookies.find((value) =>
      value.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
    const session = sessions.get(id);
    return session?.expiry > Date.now() ? session : null;
  },
}) : null;

const contentTypes = { html: "text/html", js: "text/javascript", css: "text/css" };
const viteAsset = /^assets\/[\w-]+\.(?:js|css)$/;

async function sendAsset(res, file, buildCommand) {
  const body = await readFile(file).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!body) {
    res.writeHead(buildCommand ? 503 : 404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(buildCommand ? "Build the client with " + buildCommand + "." : "");
    return;
  }
  const extension = String(file).split(".").at(-1);
  res.writeHead(200, { "Content-Type": contentTypes[extension] + "; charset=utf-8" });
  res.end(body);
}

const publicResources = /^\/api\/(?:auth\/(?:me|local\/(?:encryption-key|login|logout))|v2\/assistants(?:\/[a-zA-Z0-9-]+(?:\/(?:capabilities|messages(?:\/stream)?|conversations|actions|lifecycle|nudges)(?:\/[a-zA-Z0-9_-]+)*)?)?)$/;

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  res.setHeader("Cache-Control", "no-store");
  if (!["localhost:" + port, "127.0.0.1:" + port].includes(req.headers.host)
      || req.headers["sec-fetch-site"] === "cross-site"
      || req.headers.origin && req.headers.origin !== "http://" + req.headers.host) {
    res.writeHead(403).end();
    return;
  }
  if (url.pathname === "/demo-config" && req.method === "GET") {
    res.writeHead(200, {"Content-Type": "application/json"}).end(JSON.stringify({
      mode, agentUiHost, support, directMock, apiBasePath: bff ? prefix : "",
    }));
    return;
  }
  if (probeAssets && req.method === "GET") {
    if (url.pathname === "/oc2-runtime-config.js" || url.pathname === "/readiness/oc2-runtime-config.js") {
      const config = { identityMode: bff ? "host-session" : "local-session", apiBasePath: bff ? prefix : "",
        agentUiHostUrl: agentUiHost };
      res.writeHead(200, {"Content-Type":"text/javascript"});
      res.end("window.oc2RuntimeConfig = Object.freeze(" + JSON.stringify(config) + ");");
      return;
    }
    if (url.pathname === "/agent-ui-host-probe.html") {
      return sendAsset(res, probeAssets + "/client/agent-ui-host-probe.html");
    }
    const probePrefix = "/readiness/";
    if (url.pathname.startsWith(probePrefix) && viteAsset.test(url.pathname.slice(probePrefix.length))) {
      return sendAsset(res, probeAssets + "/client/" + url.pathname.slice(probePrefix.length));
    }
  }
  if (url.pathname === "/host/session" && mode === "bff" && req.method === "POST") {
    if ("http://" + req.headers.host !== parentOrigin) {
      res.writeHead(403).end();
      return;
    }
    try {
      const profile = await fetch(new URL("/api/auth/me", upstream), {
        headers: { authorization: "Bearer " + fixtureToken }, signal: AbortSignal.timeout(5000),
      });
      if (!profile.ok) {
        res.writeHead(401).end();
        return;
      }
      const { tenantId } = await profile.json();
      for (const [key, session] of sessions) if (session.expiry <= Date.now()) sessions.delete(key);
      const id = randomUUID();
      sessions.set(id, { token: fixtureToken, csrf: randomUUID(), tenantId, expiry: Date.now() + sessionAge });
      res.setHeader("Set-Cookie", cookieName + "=" + id + "; Path=/; HttpOnly; SameSite=Strict");
      res.writeHead(204).end();
    } catch {
      res.writeHead(502).end();
    }
    return;
  }
  if (bff && url.pathname.startsWith(prefix + "/")) {
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      const method = req.method;
      const hasBody = !["GET", "HEAD"].includes(method);
      const origin = "http://" + req.headers.host;
      const incoming = new Request(origin + url.pathname + url.search, {
        method, headers: req.headers, signal: controller.signal,
        ...(hasBody && { body: Readable.toWeb(req), duplex: "half" }),
      });
      const outgoing = await bff(incoming);
      res.writeHead(outgoing.status, Object.fromEntries(outgoing.headers));
      if (outgoing.body) {
        res.flushHeaders();
        pipeline(Readable.fromWeb(outgoing.body), res, () => {});
      } else res.end();
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    }
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    if (bff || !publicResources.test(url.pathname)) {
      res.writeHead(404).end();
      return;
    }
    const headers = {};
    for (const key of ["accept", "content-type", "content-length", "idempotency-key", "authorization",
      "x-csrf-token", "x-oc-tenant", "if-match"]) {
      if (req.headers[key]) headers[key] = req.headers[key];
    }
    const browserCookies = req.headers.cookie?.split("; ") ?? [];
    const ocCookies = browserCookies.filter((value) => /^(AIA_SESSION|AIA_CSRF)=/.test(value));
    if (ocCookies.length) headers.cookie = ocCookies.join("; ");
    if (mode === "fixture" && fixtureToken && !headers.authorization) {
      delete headers.cookie;
      headers.authorization = "Bearer " + fixtureToken;
    }
    const proxy = request(new URL(url.pathname + url.search, upstream), {
      method: req.method, headers,
    }, (response) => {
      for (const key of ["content-type", "set-cookie", "location", "retry-after", "x-oc-tenant"]) {
        if (response.headers[key]) res.setHeader(key, response.headers[key]);
      }
      res.writeHead(response.statusCode);
      res.flushHeaders();
      pipeline(response, res, () => {});
    });
    proxy.on("error", () => {
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    });
    res.on("close", () => proxy.destroy());
    req.pipe(proxy);
    return;
  }
  if (req.method !== "GET") {
    res.writeHead(404).end();
    return;
  }
  const android = url.pathname.startsWith("/android/");
  const root = android ? "./.run/android-client/" : "./dist/";
  const relative = url.pathname.slice(android ? "/android/".length : 1);
  try {
    if (!relative) {
      return await sendAsset(res, new URL(root + "index.html", import.meta.url),
        android ? "npm run build:android" : "npm run build");
    }
    if (viteAsset.test(relative)) return await sendAsset(res, new URL(root + relative, import.meta.url));
    res.writeHead(404).end();
  } catch {
    res.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.info("OC Demo http://127.0.0.1:" + port));
