import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const [origin, directory] = process.argv.slice(2);
const tenantId = "a2236be2-f730-4f89-ac4b-0fa6e6e57203";
const principalId = "98c14cb1-2620-4c24-b222-d54aa92cf3d1";
const identity = "f21fb50f-9788-4480-ab43-585f53bbad52";
const hash = createHash("sha256");
// OC's E2E migration provides member-one and its stable identity in the isolated database.
for (const value of ["identity", identity, "issuer", "test-fixture", "subject", "member-one", "tenant", tenantId]) {
  const bytes = Buffer.from(value);
  const length = Buffer.alloc(4);
  length.writeInt32BE(bytes.length);
  hash.update(length).update(bytes);
}
const profile = { tenantId, principalId, authSource: hash.digest("hex"), origin, prefix: "/oc-bff",
  cookie: "oc_demo_probe=" + randomBytes(32).toString("hex") };
writeFileSync(join(directory, "profiles.json"), JSON.stringify([profile]) + "\n", { mode: 0o600, flag: "wx" });
writeFileSync(join(directory, "proof-key"), randomBytes(32).toString("hex") + "\n", { mode: 0o600, flag: "wx" });
