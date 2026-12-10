import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { run } from "@/lib/db";
import { adminSnapshot } from "@/lib/election";
import { assertSameOrigin,HttpError,jsonError,privateHeaders,readJson } from "@/lib/http";
const options=z.object({action:z.enum(["open","close","publish","reset","set_deadline"]),confirmation:z.string().optional(),endsAt:z.iso.datetime().nullable().optional()});

export async function GET(request:Request) {
  try { await requireAdmin(request);return Response.json(await adminSnapshot(),{headers:privateHeaders}); }
  catch(error) {return jsonError(error);}
}
export async function PATCH(request:Request) {
  try {
    assertSameOrigin(request);
    await requireAdmin(request);
    const {action,confirmation,endsAt}=options.parse(await readJson(request));
    if(action==="reset"&&confirmation!=="СБРОС")throw new HttpError(400,"Введите СБРОС для подтверждения");
    const transitions={open:["preparation","open"],close:["open","closed"],publish:["closed","published"],reset:[null,"preparation"]} as const;
    if(action==="set_deadline") {
      const result=await run("UPDATE settings SET voting_ends_at=? WHERE voting_status<>'published'",endsAt??null);
      if(!result.meta.changes)throw new HttpError(409,"Результаты уже опубликованы");
      return Response.json({ok:true},{headers:privateHeaders});
    }
    const [from,status]=transitions[action];
    const result=await run(`UPDATE settings SET voting_status=?,
      voting_ends_at=CASE WHEN ?='preparation' THEN NULL WHEN ?='open' THEN coalesce(?,voting_ends_at) ELSE voting_ends_at END,
      results_published_at=CASE WHEN ?='published' THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE NULL END
      WHERE id=1 AND (? IS NULL OR voting_status=?)`,status,status,status,endsAt??null,status,from,from);
    if(!result.meta.changes)throw new HttpError(409,"Переход недоступен в текущем состоянии");
    return Response.json({ok:true,status},{headers:privateHeaders});
  } catch(error){return jsonError(error);}
}
