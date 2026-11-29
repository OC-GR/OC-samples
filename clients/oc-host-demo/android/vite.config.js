import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL("./client", import.meta.url)),
  base: "/android/",
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL("../.run/android-client", import.meta.url)),
    emptyOutDir: true,
  },
});
