import { requireParticipant } from "@/lib/auth/session";
import { publishedSnapshot } from "@/lib/election";
import { jsonError, privateHeaders } from "@/lib/http";
export async function GET(request:Request) {
  try { await requireParticipant(request); return Response.json(await publishedSnapshot(),{headers:privateHeaders}); }
  catch(error) { return jsonError(error); }
}
