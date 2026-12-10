import { requireAdmin } from "@/lib/auth/session";
import { cleanupStorage } from "@/lib/storage";
import { assertSameOrigin,jsonError,privateHeaders } from "@/lib/http";
export async function POST(request:Request) {
  try{ assertSameOrigin(request);await requireAdmin(request);return Response.json(await cleanupStorage(),{headers:privateHeaders}); }
  catch(error){return jsonError(error);}
}
