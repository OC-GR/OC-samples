import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const reports = fileURLToPath(new URL("../.run/reports/", import.meta.url));

export function reportPath(filename, directory = reports) {
  mkdirSync(directory, { recursive: true });
  return join(directory, filename);
}
