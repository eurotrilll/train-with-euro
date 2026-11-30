import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Libraries change rarely: their own files stay cached on phones across app updates
        manualChunks(id: string) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return "react";
          if (/node_modules\/@supabase\//.test(id)) return "supabase";
        },
      },
    },
  },
  // unit tests only; the browser tests in tests/e2e run with Playwright (npm run e2e)
  test: { environment: "node", include: ["src/**/*.test.ts", "worker/**/*.test.ts"] },
} as any);
