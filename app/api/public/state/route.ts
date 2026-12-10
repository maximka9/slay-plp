import { first } from "@/lib/db";
import { effectiveStatus, type Settings } from "@/lib/election";
import { jsonError, privateHeaders } from "@/lib/http";
export async function GET() {
  try {
    const s=(await first<Settings & {nominationsCount:number}>("SELECT settings.*,(SELECT count(*) FROM nominations WHERE active=1) nominationsCount FROM settings"))!;
    return Response.json({status:effectiveStatus(s),endsAt:s.voting_ends_at,nominationsCount:s.nominationsCount},{headers:privateHeaders});
  } catch(error) {return jsonError(error);}
}
