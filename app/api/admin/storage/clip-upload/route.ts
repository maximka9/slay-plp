import { requireAdmin } from "@/lib/auth/session";
import { first } from "@/lib/db";
import { idSchema } from "@/lib/admin-input";
import { maxClipBytes } from "@/lib/env";
import { assertSameOrigin,HttpError,jsonError,privateHeaders } from "@/lib/http";
import { uploadClip } from "@/lib/storage";
export async function PUT(request:Request) {
  try {
    assertSameOrigin(request);const user=await requireAdmin(request);
    const id=idSchema.parse(new URL(request.url).searchParams.get("nominationId"));
    if(!await first("SELECT 1 FROM nominations WHERE id=?",id))throw new HttpError(404,"Номинация не найдена");
    return Response.json({path:await uploadClip(request,id,user.discordId,maxClipBytes())},{headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
