import { defineConfig } from "astro/config";
import node from "@astrojs/node";

export default defineConfig({
  output: "server",
  server: {
    port: 8888,
    // explicit IPv4 rather than "localhost", which can resolve to ::1 and miss the proxy
    host: "127.0.0.1"
  },
  adapter: node({
    mode: "standalone"
  }),
  vite: {
    server: {
      watch: {
        ignored: ["**/files/**", "**/.thumbs/**"]
      }
    },
    ssr: {
      // native modules can't be bundled by vite
      external: ["@libsql/client", "libsql", "@node-rs/argon2"]
    }
  }
});
