import type { NextConfig } from "next";
import os from "os";

const isProd = process.env.NODE_ENV === "production";

const localIps = Object.values(os.networkInterfaces())
  .flat()
  .filter((iface): iface is os.NetworkInterfaceInfo => Boolean(iface && !iface.internal && iface.family === "IPv4"))
  .map((iface) => iface.address);

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "font-src 'self' data:",
  `media-src 'self' https: blob: data:${isProd ? "" : " http://localhost:* http://127.0.0.1:*"}`,
  `connect-src 'self' https: blob: data:${isProd ? "" : " http://localhost:* http://127.0.0.1:* ws: wss:"}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
      ],
    },
  ],
  // Allow mobile and local network access in development (hostnames only)
  allowedDevOrigins: localIps,
};

export default nextConfig;
