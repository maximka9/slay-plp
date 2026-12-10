import { requireAdmin } from "@/lib/auth/session";
import { idSchema,nominationInput } from "@/lib/admin-input";
import { first,run } from "@/lib/db";
import { assertSameOrigin,HttpError,jsonError,privateHeaders,readJson } from "@/lib/http";
type Context={params:Promise<{id:string}>};
export async function PATCH(request:Request,context:Context) {
  try{
    assertSameOrigin(request);await requireAdmin(request);
    const n=nominationInput.partial().parse(await readJson(request)),id=idSchema.parse((await context.params).id);
    const nomination=await first(`UPDATE nominations SET title=coalesce(?,title),description=coalesce(?,description),icon=coalesce(?,icon),
      sort_order=coalesce(?,sort_order),active=coalesce(?,active),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? RETURNING *`,
      n.title??null,n.description??null,n.icon??null,n.sortOrder??null,n.active===undefined?null:Number(n.active),id);
    if(!nomination)throw new HttpError(404,"Номинация не найдена");
    return Response.json({nomination},{headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
export async function DELETE(request:Request,context:Context) {
  try{
    assertSameOrigin(request);await requireAdmin(request);
    const result=await run("DELETE FROM nominations WHERE id=?",idSchema.parse((await context.params).id));
    if(!result.meta.changes)throw new HttpError(404,"Номинация не найдена");
    return Response.json({ok:true},{headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
