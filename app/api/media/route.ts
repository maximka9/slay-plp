import { identity,requireParticipant } from "@/lib/auth/session";
import { first } from "@/lib/db";
import { HttpError,jsonError } from "@/lib/http";
import { serveObject } from "@/lib/storage";
export async function GET(request:Request) {
  try{
    const user=await identity(request);
    if(!user?.isAdmin)await requireParticipant(request);
    const key=new URL(request.url).searchParams.get("object");
    if(!key||!(/^(avatars|clips|thumbnails|snapshots)\/[a-zA-Z0-9/_\-.]{1,200}$/).test(key)||key.split("/").includes(".."))throw new HttpError(404,"Файл недоступен");
    const used=await first(`SELECT 1 WHERE EXISTS(SELECT 1 FROM participants WHERE avatar_object_key=? OR discord_avatar=?)
      OR EXISTS(SELECT 1 FROM clips c JOIN nominations n ON n.id=c.nomination_id WHERE (c.object_key=? OR c.thumbnail_object_key=?) AND (n.active=1 OR ?=1))
      OR EXISTS(SELECT 1 FROM published_media m JOIN settings s WHERE m.object_key=? AND s.voting_status='published')`,key,key,key,key,Number(user?.isAdmin??false),key);
    if(!used)throw new HttpError(404,"Файл недоступен");
    return await serveObject(request,key);
  }catch(error){return jsonError(error);}
}
export const HEAD=GET;
