import type { NextConfig } from "next";

const supabaseOrigin = (() => {
  try { return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : null; }
  catch { return null; }
})();
const supabaseHost = supabaseOrigin ? new URL(supabaseOrigin).hostname : null;
const scriptPolicy = process.env.NODE_ENV === "development" ? "'self' 'unsafe-inline' 'unsafe-eval'" : "'self' 'unsafe-inline'";
const connectPolicy = ["'self'", supabaseHost ? supabaseOrigin : "", supabaseHost ? `wss://${supabaseHost}` : "", process.env.NODE_ENV === "development" ? "ws:" : ""].filter(Boolean).join(" ");
const csp = [
  "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'self'",
  `script-src ${scriptPolicy}`, "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: https://i.ytimg.com https://i.vimeocdn.com${supabaseHost ? ` ${supabaseOrigin}` : ""}`,
  `media-src 'self' blob: https:${supabaseHost ? ` ${supabaseOrigin}` : ""}`,
  "frame-src https://www.youtube-nocookie.com https://player.vimeo.com", `connect-src ${connectPolicy}`,
].join("; ");

const nextConfig: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: "50mb" } },
  images: { remotePatterns: supabaseHost ? [{ protocol: "https", hostname: supabaseHost }] : [] },
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Content-Security-Policy", value: csp },
      ],
    }];
  },
};

export default nextConfig;
