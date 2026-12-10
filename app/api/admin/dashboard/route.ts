import { requireAdmin } from "@/lib/auth/session";
import { dashboard } from "@/lib/election";
import { jsonError,privateHeaders } from "@/lib/http";
export async function GET(request:Request) {
  try { const user=await requireAdmin(request);return Response.json({...await dashboard(),user:{discordId:user.discordId}},{headers:privateHeaders});}
  catch(error){return jsonError(error);}
}
