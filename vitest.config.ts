import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// Unit tests should exercise handlers directly, without converting them to RPC stubs.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    // Never let a test open the real app database (or fight the running app for it).
    env: { HIGHGROW_IN_MEMORY: "1" },
    // Starting the embedded database can take several seconds on a busy machine.
    testTimeout: 30_000,
  },
});
