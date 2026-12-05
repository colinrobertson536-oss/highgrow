import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

// Plain Vite + TanStack Start config. Builds a standalone Node server into .output/
// (run with `npm start`), which the desktop shell will launch in a later phase.
export default defineConfig({
  server: { port: 3000 },
  resolve: { dedupe: ["react", "react-dom", "@tanstack/react-router", "@tanstack/react-query"] },
  plugins: [
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tailwindcss(),
    // src/server.ts wraps the SSR entry with the app's error page.
    tanstackStart({ server: { entry: "server" } }),
    nitro({
      preset: "node-server",
      // PGlite loads its WebAssembly, data and extension files from its own
      // package folder, so copy the whole package instead of bundling it.
      traceDeps: ["@electric-sql/pglite*"],
    }),
    viteReact(),
  ],
});
