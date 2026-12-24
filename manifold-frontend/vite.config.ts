import path from "path"
import { URL } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { loadEnv } from "vite"
import { defineConfig } from "vitest/config"

const DEFAULT_STORAGE_ORIGINS = "http://localhost:8333,http://127.0.0.1:8333"

function parseOrigins(raw: string): string[] {
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map((value) => {
      const url = new URL(value)
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error(`Unsupported storage origin protocol: ${value}`)
      }
      return url.origin
    })
}

function buildCsp(apiBaseUrl: string, storageOrigins: string[]) {
  const connectSources = ["'self'"]
  if (!apiBaseUrl.startsWith("/")) {
    connectSources.push(new URL(apiBaseUrl).origin)
  }
  connectSources.push(...storageOrigins)

  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' blob:",
    "font-src 'self' data: blob:",
    `img-src 'self' data: blob: ${storageOrigins.join(" ")}`,
    `connect-src ${connectSources.join(" ")}`,
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ")
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, "")
  const apiBaseUrl = env.VITE_API_BASE_URL ?? "/api"
  const storageOrigins = parseOrigins(
    env.VITE_STORAGE_ORIGINS ?? DEFAULT_STORAGE_ORIGINS
  )
  const csp = buildCsp(apiBaseUrl, storageOrigins)

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: "manifold-production-csp",
        apply: "build",
        transformIndexHtml(html: string) {
          return html.replace(
            "</head>",
            `    <meta http-equiv="Content-Security-Policy" content="${csp}">\n  </head>`
          )
        },
      },
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      proxy: {
        // The gateway has no CORS configuration, so a browser call from the dev
        // server origin (5173) to the gateway origin (3000) is blocked. Setting
        // VITE_API_BASE_URL=/api routes calls through this proxy instead, which
        // makes them same-origin. Not used while the base URL points at 3000.
        "/api": {
          target: env.VITE_GATEWAY_URL ?? "http://localhost:3000",
          changeOrigin: true,
        },
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
      globals: false,
    },
  }
})
