import { requireAdmin } from "@/lib/auth/session";
import { all,first } from "@/lib/db";
import { nominationInput } from "@/lib/admin-input";
import { assertSameOrigin,jsonError,privateHeaders,readJson } from "@/lib/http";
export async function GET(request:Request) {
  try{
    await requireAdmin(request);
    const rows=await all<{candidate_ids:string}>(`SELECT n.*, (SELECT json_group_array(participant_id)
      FROM nomination_candidates WHERE nomination_id=n.id) candidate_ids FROM nominations n ORDER BY sort_order,id`);
    return Response.json({nominations:rows.map(({candidate_ids,...n})=>({...n,candidateIds:JSON.parse(candidate_ids)}))},{headers:privateHeaders});
  } catch(error){return jsonError(error);}
}
export async function POST(request:Request) {
  try{
    assertSameOrigin(request);await requireAdmin(request);
    const n=nominationInput.parse(await readJson(request));
    const nomination=await first(`INSERT INTO nominations(id,title,description,icon,sort_order,active)
      VALUES(?,?,?,?,coalesce(?,(SELECT coalesce(max(sort_order),0)+10 FROM nominations)),?) RETURNING *`,
      crypto.randomUUID(),n.title,n.description??"",n.icon??"trophy",n.sortOrder??null,Number(n.active??true));
    return Response.json({nomination},{status:201,headers:privateHeaders});
  }catch(error){return jsonError(error);}
}
