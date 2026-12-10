import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { all,first } from "@/lib/db";
import { idSchema,uuid } from "@/lib/admin-input";
import { assertSameOrigin,HttpError,jsonError,privateHeaders } from "@/lib/http";
import { classifyClip } from "@/lib/media";
import { avatar,multipart,validateClipUpload } from "@/lib/storage";
export async function GET(request:Request) {
  try{await requireAdmin(request);return Response.json({clips:await all("SELECT *,object_key AS storage_path FROM clips ORDER BY nomination_id,sort_order,id")},{headers:privateHeaders});}
  catch(error){return jsonError(error);}
}
export async function POST(request:Request) {
  try{
    assertSameOrigin(request);const owner=await requireAdmin(request);
    const form=await multipart(request);
    const n=idSchema.parse(form.get("nominationId"));
    const p=form.get("participantId")?uuid.parse(form.get("participantId")):null;
    const title=z.string().trim().min(1).max(120).parse(form.get("title"));
    const description=z.string().trim().max(2000).parse(form.get("description")??"");
    const sort=z.coerce.number().int().min(-100000).max(100000).parse(form.get("sortOrder")??0);
    const key=z.string().max(128).parse(form.get("storagePath")??"");
    const external=z.string().max(2000).parse(form.get("externalUrl")??"").trim();
    if(Boolean(key)===Boolean(external))throw new HttpError(400,"Укажите один источник клипа");
    if(key)await validateClipUpload(key,n,owner.discordId);
    if(external&&!classifyClip(external))throw new HttpError(400,"Укажите действительную HTTPS-ссылку");
    const thumbnail=await avatar(form.get("thumbnail"),"thumbnails");
    const clip=await first("INSERT INTO clips(id,nomination_id,participant_id,title,description,source_type,object_key,external_url,thumbnail_object_key,sort_order) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING *",crypto.randomUUID(),n,p,title,description,key?"upload":"external",key||null,external||null,thumbnail,sort);
    return Response.json({clip},{status:201,headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
