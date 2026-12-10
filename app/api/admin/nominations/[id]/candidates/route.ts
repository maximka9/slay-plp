import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { batch,first,sql } from "@/lib/db";
import { idSchema,uuid } from "@/lib/admin-input";
import { assertSameOrigin,HttpError,jsonError,privateHeaders,readJson } from "@/lib/http";
export async function PUT(request:Request,context:{params:Promise<{id:string}>}) {
  try{
    assertSameOrigin(request);await requireAdmin(request);
    const id=idSchema.parse((await context.params).id);
    if(!await first("SELECT id FROM nominations WHERE id=?",id))throw new HttpError(404,"Номинация не найдена");
    const {participantIds}=z.object({participantIds:z.array(uuid).max(500)}).parse(await readJson(request));
    const ids=[...new Set(participantIds)], encoded=JSON.stringify(ids);
    await batch([
      sql("DELETE FROM nomination_candidates WHERE nomination_id=? AND participant_id NOT IN (SELECT value FROM json_each(?))",id,encoded),
      sql(`INSERT INTO nomination_candidates(nomination_id,participant_id)
        SELECT ?,value FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM nomination_candidates WHERE nomination_id=? AND participant_id=j.value)`,id,encoded,id),
    ]);
    return Response.json({ok:true,participantIds:ids},{headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
