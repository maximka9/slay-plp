import { callback } from "@/lib/auth/discord";
export const dynamic = "force-dynamic";
export function GET(request: Request) { return callback(request); }
