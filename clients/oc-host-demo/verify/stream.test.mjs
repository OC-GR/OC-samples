import assert from "node:assert/strict";
import { test } from "node:test";
import { frames } from "../shared/oc.mjs";

test("reads OC SSE across byte, CRLF and event boundaries", async () => {
  const encoder = new TextEncoder();
  const wire = encoder.encode('event: text.delta\r\ndata: {"delta":"中文"}\r\n\r\n' +
    ': heartbeat\n\nevent: message.completed\ndata: {"turn_id":"turn_1"}\n\n');
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of wire) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  });
  const events = [];
  for await (const event of frames(stream)) events.push(event);
  assert.deepEqual(events, [
    {type:"text.delta",value:{delta:"中文"}},
    {type:"message.completed",value:{turn_id:"turn_1"}},
  ]);
});

test("keeps BFF bootstrap and credentials scoped to each transport", async (context) => {
  const { createChatTransport } = await import("@aap/chat-ui/transport");
  const requests = [];
  context.mock.method(globalThis, "fetch", async (path, init) => {
    if (path.endsWith("/auth/me")) {
      const host = path.split("/")[1];
      return Response.json({ authenticated: true, tenantId: host, hostCsrf: host + "-csrf" });
    }
    requests.push({ path, tenant: init.headers.get("X-OC-Tenant"),
      csrf: init.headers.get("X-OC-Host-CSRF"), bearer: init.headers.get("Authorization") });
    return Response.json({});
  });
  const left = createChatTransport({ mode: "bff", apiBasePath: "/left" });
  const right = createChatTransport({ mode: "bff", apiBasePath: "/right" });
  await Promise.all([left.request("/api/v2/test", { body: {} }), right.request("/api/v2/test", { body: {} })]);
  assert.deepEqual(requests.sort((a, b) => a.path.localeCompare(b.path)), [
    { path: "/left/api/v2/test", tenant: "left", csrf: "left-csrf", bearer: null },
    { path: "/right/api/v2/test", tenant: "right", csrf: "right-csrf", bearer: null },
  ]);
});
