import type { NextConfig } from "next";

const development = process.env.NODE_ENV !== "production";
const apiUrl = URL.parse(
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000/api/v1",
);
const isLocalApi = apiUrl && ["localhost", "127.0.0.1", "[::1]"].includes(apiUrl.hostname);
if (
  !apiUrl ||
  (apiUrl.protocol !== "https:" && !(isLocalApi && apiUrl.protocol === "http:")) ||
  apiUrl.username ||
  apiUrl.password ||
  apiUrl.search ||
  apiUrl.hash
) {
  throw new Error("NEXT_PUBLIC_API_URL requer HTTPS fora do loopback e não aceita credenciais, query ou fragmento.");
}
const apiOrigin = apiUrl.origin;
const policy = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline'" + (development ? " 'unsafe-eval'" : ""),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "worker-src 'self'",
  `connect-src 'self' ${apiOrigin}${development ? " ws: wss:" : ""}`,
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: policy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, max-age=0, must-revalidate" }],
      },
      {
        source: "/reset-password",
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      },
    ];
  },
};

export default nextConfig;
