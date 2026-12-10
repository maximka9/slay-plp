import { identity,requireParticipant } from "@/lib/auth/session";
import { first } from "@/lib/db";
import { uuid } from "@/lib/admin-input";
import { HttpError,jsonError,privateHeaders } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,context:Context) {
  try{
    const user=await identity(request);
    if(!user?.isAdmin)await requireParticipant(request);
    const clip=await first<{object_key:string}>("SELECT c.object_key FROM clips c JOIN nominations n ON n.id=c.nomination_id WHERE c.id=? AND (n.active=1 OR ?=1)",uuid.parse((await context.params).id),Number(user?.isAdmin??false));
    if(!clip?.object_key)throw new HttpError(404,"Клип недоступен");
    return Response.json({url:`/api/media?object=${encodeURIComponent(clip.object_key)}`},{headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
