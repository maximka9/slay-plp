import { readFileSync, writeFileSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

const [source, files, outputArg, mappingPath] = process.argv.slice(2);
if (!source || !files) throw new Error("Usage: node scripts/prepare-legacy-import.mjs backup.json media-directory [new-import.sql|-] [discord-map.json]");
const output=outputArg==="-"?undefined:outputArg;
const data=JSON.parse(readFileSync(source,"utf8"));
const mapping=mappingPath?JSON.parse(readFileSync(mappingPath,"utf8")):{};
const schema=readFileSync(new URL("../d1/migrations/0001_election.sql",import.meta.url),"utf8");
const literal=value=>value===null||value===undefined?"NULL":typeof value==="number"?String(value):"'"+String(value).replaceAll("'","''")+"'";
const rows=[];
const add=(table,columns,values)=>rows.push(`INSERT INTO ${table}(${columns}) VALUES(${values.map(literal).join(",")});`);
const objects=new Set(),root=resolve(files);
function media(bucket,path){
  if(!path)return null;
  if(typeof path!=="string"||!/^[-a-zA-Z0-9_./]+$/.test(path)||path.split("/").some(part=>!part||part==="."||part===".."))throw new Error("Invalid legacy object key");
  const key=bucket+"/"+path,full=resolve(root,key);
  if(!full.startsWith(root+sep)||!statSync(full).isFile())throw new Error("Media missing: "+key);
  objects.add(key);return key;
}
const tables=["participants","nominations","candidates","clips","ballots","votes"];
for(const key of tables)if(!Array.isArray(data[key]))throw new Error("Missing export: "+key);
if(!["preparation","open","closed","published"].includes(data.settings?.voting_status))throw new Error("Invalid voting status");
const open=data.settings.voting_status==="open";
const historical=new Set([...data.ballots.map(ballot=>ballot.participant_id),...data.votes.map(vote=>vote.candidate_id)]);
const unmappedFrozenParticipants=[];
const usedIds=new Set();
for(const p of data.participants) {
  const discord=mapping[p.id]??null;
  if(discord!==null && (typeof discord!=="string"||!/^\d{17,20}$/.test(discord)||usedIds.has(discord)))throw new Error("Invalid or conflicting Discord ID mapping");
  if(discord)usedIds.add(discord);
  else if(open || historical.has(p.id))unmappedFrozenParticipants.push(p.id);
  add("participants","id,display_name,discord_id,avatar_object_key,active,can_vote,created_at,updated_at",[p.id,p.name,discord,media("avatars",p.avatar_path),+p.active,1,p.created_at,p.updated_at]);
}
for(const n of data.nominations)add("nominations","id,title,description,icon,sort_order,active,created_at,updated_at",[n.id,n.title,n.description,n.icon,n.sort_order,+n.active,n.created_at,n.updated_at]);
for(const c of data.candidates)add("nomination_candidates","nomination_id,participant_id",[c.nomination_id,c.participant_id]);
for(const c of data.clips)add("clips","id,nomination_id,participant_id,title,description,source_type,object_key,external_url,sort_order,created_at",
 [c.id,c.nomination_id,c.participant_id,c.title,c.description,c.source_type,media("clips",c.storage_path),c.external_url,c.sort_order,c.created_at]);
for(const b of data.ballots)add("ballots","id,participant_id,submitted_at",[b.id,b.participant_id,b.submitted_at]);
for(const v of data.votes)add("votes","id,ballot_id,nomination_id,candidate_id",[v.id,v.ballot_id,v.nomination_id,v.candidate_id]);
if(data.settings.voting_status==="published"){
  if(!Array.isArray(data.published))throw new Error("Published election is missing its frozen snapshot");
  const snapshot=data.published.map(r=>({...r,candidates:r.candidates.map(c=>({...c,avatar_path:media("avatars",c.avatar_path)}))}));
  add("published_results","id,payload",[1,JSON.stringify(snapshot)]);
  for(const key of new Set(snapshot.flatMap(r=>r.candidates.map(c=>c.avatar_path)).filter(Boolean))) add("published_media","object_key",[key]);
}
const gates=["ballot_gate","vote_gate","clip_claim","state_transitions","freeze_results","avatar_attach_insert","avatar_attach_update","discord_avatar_attach"];
const definitions=schema.split(/(?<=;)\s*\n(?=CREATE |INSERT )/).filter(statement=>gates.some(g=>statement.startsWith("CREATE TRIGGER "+g+" ")));
if(definitions.length!==gates.length)throw new Error("Could not preserve D1 migration triggers");
const statements=[
  "CREATE TABLE import_guard(fresh INTEGER CHECK(fresh=1));",
  "INSERT INTO import_guard SELECT NOT EXISTS(SELECT 1 FROM participants) AND NOT EXISTS(SELECT 1 FROM ballots) AND NOT EXISTS(SELECT 1 FROM clips) AND (SELECT voting_status='preparation' FROM settings);",
  "DELETE FROM nominations WHERE id IN ('slay-king','slau-queen','zavoz','charisma','zavozyator','gamer','low-skill','pereobuv');",
  ...gates.map(g=>"DROP TRIGGER "+g+";"),
  ...rows,
  `UPDATE settings SET voting_status=${literal(data.settings.voting_status)},voting_ends_at=${literal(data.settings.voting_ends_at)},results_published_at=${literal(data.settings.results_published_at)} WHERE id=1;`,
  ...definitions,"DROP TABLE import_guard;",
];
const db=new DatabaseSync(":memory:");
db.exec(schema);
db.exec("BEGIN;\n"+statements.join("\n")+"\nCOMMIT;");
if(db.prepare("PRAGMA foreign_key_check").all().length)throw new Error("Foreign key violations");
const counts=Object.fromEntries(tables.map(table=>[table,db.prepare("SELECT count(*) n FROM "+(table==="candidates"?"nomination_candidates":table)).get().n]));
for(const table of tables)if(counts[table]!==data[table].length)throw new Error("Unexpected row count: "+table);
const total=db.prepare("SELECT sum(total_votes) n FROM election_results").get().n??0;
if(total!==data.votes.length)throw new Error("Aggregated totals do not match votes");
if(data.published && data.published.reduce((sum,r)=>sum+r.totalVotes,0)!==total)throw new Error("Frozen totals do not match votes");
if(output) writeFileSync(output,statements.join("\n"),{flag:"wx",mode:0o600});
console.log(JSON.stringify({counts,objects:objects.size,totalVotes:total,unmappedFrozenParticipants,mode:output?"SQL generated; no remote writes":"dry-run"},null,2));
