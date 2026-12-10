import { requireAdmin } from "@/lib/auth/session";
import { exportElection } from "@/lib/election";
import { jsonError,privateHeaders } from "@/lib/http";
export async function GET(request:Request) {
  try { await requireAdmin(request);return Response.json(await exportElection(),{headers:{...privateHeaders,"Content-Disposition":'attachment; filename="slay-plp-export.json"'}});}
  catch(error){return jsonError(error);}
}
