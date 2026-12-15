import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

/**
 * Design-review build: renders the real sidebar components on their own, with
 * the app's own stylesheet and UI primitives, so a screenshot shows what ships
 * rather than a mockup of it.
 */
export default defineConfig({
  root: `${here}render`,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": `${here}src` } },
  build: {
    outDir: `${here}render/dist`,
    emptyOutDir: true,
  },
});
