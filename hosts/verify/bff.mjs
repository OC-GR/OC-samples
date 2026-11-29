import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { reportPath } from "./report-path.mjs";

const origin = process.env.DEMO_BFF_GUARD_ORIGIN ?? "http://localhost:18883";
const root = origin + "/oc-bff";
const assistant = "/api/v2/assistants/10000001";
const profile = "/api/auth/me";
const headers = {Origin:origin};
const missing = await fetch(root+profile);
assert.equal(missing.status,401);
const started = await fetch(origin+"/host/session",{method:"POST",headers});
assert.equal(started.status,204);
const cookie = started.headers.get("set-cookie").split(";")[0];
const session = await fetch(root+profile,{headers:{Cookie:cookie}});
assert.equal(session.status,200);
assert.equal(session.headers.has("set-cookie"),false);
const {hostCsrf,tenantId} = await session.json();
assert.ok(hostCsrf && tenantId);
const write = (replace) => ({
  method:"POST", body:"{}", headers:{
    ...headers, "Cookie":cookie, "Content-Type":"application/json", "X-OC-Tenant":tenantId,
    "X-OC-Host-CSRF":hostCsrf, ...replace,
  },
});
const csrf = await fetch(root+assistant+"/lifecycle",write({"X-OC-Host-CSRF":"invalid"}));
assert.equal(csrf.status,403);
const tenant = await fetch(root+assistant+"/lifecycle",write({"X-OC-Tenant":crypto.randomUUID()}));
assert.equal(tenant.status,409);
assert.equal(tenant.headers.get("x-oc-error"),"TENANT_CONTEXT_CHANGED");
const forbidden = await fetch(root+"/api/v2/assistants/10000003/capabilities",{headers:{Cookie:cookie}});
assert.equal(forbidden.status,404);
const forged = await fetch(root+assistant+"/lifecycle",write({Authorization:"Bearer invalid"}));
assert.equal(forged.status,403);
const originDenied = await fetch(root+assistant+"/lifecycle",write({Origin:"http://localhost:9"}));
assert.equal(originDenied.status,403);
const deadline = Date.now() + 7000;
let expired;
do {
  expired = await fetch(root+profile,{headers:{Cookie:cookie}});
  if (expired.status === 401) break;
  await new Promise(resolve => setTimeout(resolve,250));
} while (Date.now() < deadline);
assert.equal(expired.status,401);
const result = {
  missingSession:missing.status, expiredSession:expired.status, wrongCsrf:csrf.status,
  changedTenant:tenant.status, deniedAssistant:forbidden.status, browserBearer:forged.status,
  crossOrigin:originDenied.status,
};
writeFileSync(reportPath("stage11-bff-failures.json"),JSON.stringify(result,null,2)+"\n");
console.log(JSON.stringify(result,null,2));
