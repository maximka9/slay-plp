import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [vinext(), cloudflare({ persistState: { path: ".wrangler/state" }, viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] } })],
});
