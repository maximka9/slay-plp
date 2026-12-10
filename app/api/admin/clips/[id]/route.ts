import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { uuid } from "@/lib/admin-input";
import { first,run } from "@/lib/db";
import { classifyClip } from "@/lib/media";
import { assertSameOrigin,HttpError,jsonError,privateHeaders,readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};
const payload=z.object({title:z.string().trim().min(1).max(120),description:z.string().trim().max(2000),participantId:uuid.nullable(),externalUrl:z.string().max(2000).nullable(),sortOrder:z.number().int()}).partial();
export async function PATCH(request:Request,context:Context) {
  try{
    assertSameOrigin(request);await requireAdmin(request);
    const id=uuid.parse((await context.params).id),p=payload.parse(await readJson(request));
    if(p.externalUrl&&!classifyClip(p.externalUrl))throw new HttpError(400,"Укажите действительную HTTPS-ссылку");
    const clip=await first(`UPDATE clips SET title=coalesce(?,title),description=coalesce(?,description),
      participant_id=CASE WHEN ?=1 THEN ? ELSE participant_id END,
      external_url=CASE WHEN source_type='external' THEN coalesce(?,external_url) ELSE NULL END,
      sort_order=coalesce(?,sort_order) WHERE id=? RETURNING *`,p.title??null,p.description??null,Number(p.participantId!==undefined),p.participantId??null,p.externalUrl||null,p.sortOrder??null,id);
    if(!clip)throw new HttpError(404,"Клип не найден");
    return Response.json({clip},{headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
export async function DELETE(request:Request,context:Context) {
  try{
    assertSameOrigin(request);await requireAdmin(request);
    if(!(await run("DELETE FROM clips WHERE id=?",uuid.parse((await context.params).id))).meta.changes)throw new HttpError(404,"Клип не найден");
    return Response.json({ok:true},{headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
