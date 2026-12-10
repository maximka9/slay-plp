import { all,avatarUrl,batch,first,sql } from "@/lib/db";
import { HttpError } from "@/lib/http";

export type Settings={voting_status:"preparation"|"open"|"closed"|"published";voting_ends_at:string|null;results_published_at:string|null};
export type Candidate={id:string;name:string;avatar_path:string|null;discordAvatar:string|null;votes:number;percentage:number};
export type Result={id:string;title:string;description:string;icon:string;totalVotes:number;candidates:Candidate[]};
type ResultRow=Omit<Result,"totalVotes"|"candidates">&{total_votes:number;candidates:string};
export const effectiveStatus=(settings:Settings)=>settings.voting_status==="open" && settings.voting_ends_at && Date.parse(settings.voting_ends_at)<=Date.now()?"closed":settings.voting_status;

export async function publishedSnapshot() {
  const snapshot=await first<{payload:string;results_published_at:string}>(`SELECT p.payload,s.results_published_at FROM published_results p
    JOIN settings s ON s.id=p.id WHERE s.voting_status='published'`);
  if(!snapshot)throw new HttpError(403,"Результаты ещё не опубликованы");
  return { publishedAt:snapshot.results_published_at,results:formatResults(JSON.parse(snapshot.payload) as Result[]) };
}
export function formatResults(results:Result[]) {
  return results.map(result=>{
    const candidates=result.candidates.map(c=>({id:c.id,name:c.name,votes:c.votes,percentage:c.percentage,avatarUrl:avatarUrl({avatar_object_key:c.avatar_path,discord_avatar:c.discordAvatar})}));
    const max=candidates[0]?.votes??0;
    const winners=max>0?candidates.filter(c=>c.votes===max):[];
    return {...result,nominationId:result.id,nominationTitle:result.title,candidates,winners,tie:winners.length>1,winner:winners.length===1?winners[0]:null,winnerVotes:max};
  });
}
type Stats={participants:number;linked:number;eligible:number;voted:number;clips:number;nominations:number;denominator:number};
const counters=`SELECT (SELECT count(*) FROM participants) participants,
 (SELECT count(*) FROM participants WHERE discord_id IS NOT NULL) linked,
 (SELECT count(*) FROM participants WHERE active=1 AND can_vote=1 AND discord_id IS NOT NULL) eligible,
 (SELECT count(*) FROM ballots) voted,
 (SELECT count(*) FROM clips) clips,
 (SELECT count(*) FROM nominations WHERE active=1) nominations,
 (SELECT count(*) FROM participants p WHERE (p.active=1 AND p.can_vote=1 AND p.discord_id IS NOT NULL) OR EXISTS(SELECT 1 FROM ballots b WHERE b.participant_id=p.id)) denominator`;
const progress=(v:number,t:number)=>t?Math.round(v/t*100):0;
export async function dashboard() {
  const [settings,counts]=await batch([sql("SELECT * FROM settings"),sql(counters)]);
  const s=settings.results[0] as unknown as Settings,c=counts.results[0] as unknown as Stats;
  return {...c,status:s.voting_status,votingStatus:s.voting_status,endsAt:s.voting_ends_at,completion:progress(c.voted,c.denominator)};
}
export async function adminSnapshot() {
  const [settings,counts,voters,results,frozen]=await batch([
    sql("SELECT * FROM settings"),sql(counters),
    sql("SELECT b.id,b.submitted_at,json_object('id',p.id,'name',p.display_name) participant FROM ballots b JOIN participants p ON p.id=b.participant_id ORDER BY b.submitted_at DESC"),
    sql("SELECT * FROM election_results ORDER BY sort_order,id"),sql("SELECT payload FROM published_results"),
  ]);
  const s=settings.results[0] as unknown as Settings,c=counts.results[0] as unknown as Stats;
  const rows=s.voting_status==="published" && frozen.results[0] ? JSON.parse(frozen.results[0].payload as string) as Result[]
    : (results.results as unknown as ResultRow[]).map(r=>({ ...r,totalVotes:r.total_votes,candidates:JSON.parse(r.candidates) }));
  return {settings:s,status:s.voting_status,endsAt:s.voting_ends_at,resultsPublishedAt:s.results_published_at,
    voters:voters.results.map(v=>({id:v.id,submitted_at:v.submitted_at,participants:JSON.parse(v.participant as string)})),
    submittedBallots:c.voted,totalBallots:c.voted,completionPercent:progress(c.voted,c.denominator),results:formatResults(rows)};
}
export async function exportElection() {
  const [participants,nominations,candidates,election]=await Promise.all([
    all("SELECT id,display_name,discord_id,active,can_vote FROM participants"),
    all("SELECT * FROM nominations"),all("SELECT * FROM nomination_candidates"),adminSnapshot(),
  ]);
  return {exportedAt:new Date().toISOString(),participants,nominations,candidates,election};
}
