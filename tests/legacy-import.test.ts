// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync,writeFileSync,rmSync,rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect,it } from "vitest";

it("dry-runs a legacy published election including its historical ballot",()=>{
  const directory=mkdtempSync(join(tmpdir(),"plp-import-"));
  const file=join(directory,"source.json");
  try{
    const date="2026-12-10T09:00:00Z";
    const person=(id:string,name:string)=>({id,name,active:true,created_at:date,updated_at:date});
    writeFileSync(file,JSON.stringify({
      participants:[person("voter","Voter"),person("winner","Winner")],
      nominations:[{id:"nom",title:"Legacy",description:"",icon:"trophy",sort_order:1,active:true,created_at:date,updated_at:date}],
      candidates:[{nomination_id:"nom",participant_id:"winner"}],clips:[],
      ballots:[{id:"ballot",participant_id:"voter",submitted_at:date}],
      votes:[{id:"vote",ballot_id:"ballot",nomination_id:"nom",candidate_id:"winner"}],
      settings:{voting_status:"published",results_published_at:date},
      published:[{id:"nom",title:"Legacy",totalVotes:1,candidates:[{id:"winner",name:"Winner",votes:1,percentage:100}]}],
    }));
    const result=execFileSync(process.execPath,["scripts/prepare-legacy-import.mjs",file,directory],{encoding:"utf8"});
    expect(JSON.parse(result)).toMatchObject({totalVotes:1,counts:{participants:2,ballots:1,votes:1},mode:"dry-run"});
  }finally{rmSync(file,{force:true});rmdirSync(directory);}
});
