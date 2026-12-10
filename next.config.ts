import type { NextConfig } from "next";
const csp = [
  "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'self'",
  "script-src 'self' 'unsafe-inline'"+(process.env.NODE_ENV==="development"?" 'unsafe-eval'":""),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com","font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://cdn.discordapp.com https://i.ytimg.com https://i.vimeocdn.com",
  "media-src 'self' blob: https:","frame-src https://www.youtube-nocookie.com https://player.vimeo.com","connect-src 'self'",
].join("; ");
const config:NextConfig={
  poweredByHeader:false,
  async headers() { return [{
    source:"/:path*",
    headers:[
      {key:"Content-Security-Policy",value:csp},
      {key:"X-Content-Type-Options",value:"nosniff"},
      {key:"Referrer-Policy",value:"strict-origin-when-cross-origin"},
      {key:"X-Frame-Options",value:"DENY"},
      {key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=()"},
    ],
  },{
    source:"/api/:path*",headers:[{key:"Cache-Control",value:"private, no-store"}],
  },{
    source:"/admin/:path*",headers:[{key:"Cache-Control",value:"private, no-store"}],
  }]; },
};
export default config;
