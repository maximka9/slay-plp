import { z } from "zod";
import { batch, first, sql } from "@/lib/db";
import { appOrigin, isAdminDiscord, platform, snowflake } from "@/lib/env";
import { cacheDiscordAvatar } from "@/lib/storage";
import { cookie, digest, headerCookie, OAUTH_BROWSER, randomToken, revoke, SESSION, tokenPattern } from "@/lib/auth/session";

const API = "https://discord.com/api/v10";
const age = 8*60*60;
const profile = z.object({ id:z.string().regex(snowflake), username:z.string().max(80), global_name:z.string().max(80).nullish(), avatar:z.string().regex(/^(a_)?[a-f0-9]{32}$/).nullish() });

class LoginError extends Error {
  constructor(public reason: string) { super(reason); }
}

export function target(value: string | null) {
  return value === "/admin" || value === "/results" ? value : "/vote";
}

function config(request: Request) {
  const env = platform();
  const origin = appOrigin(request);
  const redirect = origin + "/api/auth/discord/callback";
  if (!env.DISCORD_CLIENT_ID || !snowflake.test(env.DISCORD_CLIENT_ID) || !env.DISCORD_CLIENT_SECRET
    || (env.DISCORD_REDIRECT_URI && env.DISCORD_REDIRECT_URI !== redirect)
    || (env.DISCORD_GUILD_ID && !snowflake.test(env.DISCORD_GUILD_ID))
    || (env.DISCORD_REQUIRED_ROLE_ID && (!env.DISCORD_GUILD_ID || !snowflake.test(env.DISCORD_REQUIRED_ROLE_ID)))) throw new LoginError("configuration");
  return { origin,redirect,client:env.DISCORD_CLIENT_ID,secret:env.DISCORD_CLIENT_SECRET,guild:env.DISCORD_GUILD_ID,role:env.DISCORD_REQUIRED_ROLE_ID };
}

function redirect(request: Request, url: string, cookies: string[] = []) {
  const headers = new Headers({ Location: new URL(url, appOrigin(request)).href, "Cache-Control":"no-store", "Referrer-Policy":"no-referrer" });
  cookies.forEach(value=>headers.append("Set-Cookie",value));
  return new Response(null,{status:303,headers});
}

export async function begin(request: Request) {
  const next = target(new URL(request.url).searchParams.get("next"));
  try {
    const cfg = config(request);
    const client = await digest(request.headers.get("CF-Connecting-IP") ?? "local");
    const [,{results}] = await batch([
      sql("DELETE FROM oauth_limits WHERE window<unixepoch()/600-2"),
      sql("INSERT INTO oauth_limits(client,window,attempts) VALUES(?,unixepoch()/600,1) ON CONFLICT(client,window) DO UPDATE SET attempts=attempts+1 RETURNING attempts",client),
    ]);
    if (Number((results[0] as {attempts:number}).attempts)>40) throw new LoginError("rate");
    const state=randomToken(), browser=randomToken(), verifier=randomToken();
    await batch([
      sql("DELETE FROM oauth_states WHERE expires_at<=unixepoch()"),
      sql("INSERT INTO oauth_states VALUES(?,?,?,?,unixepoch()+600)",await digest(state),await digest(browser),next,verifier),
    ]);
    const url=new URL("https://discord.com/oauth2/authorize");
    url.search=new URLSearchParams({ client_id:cfg.client,redirect_uri:cfg.redirect,response_type:"code",
      scope:cfg.guild ? "identify guilds.members.read":"identify",state,code_challenge:await digest(verifier),code_challenge_method:"S256" }).toString();
    return redirect(request,url.href,[headerCookie(request,OAUTH_BROWSER,browser,600)]);
  } catch(error) {
    return redirect(request,(next==="/admin"?"/admin/login":"/login")+"?error="+(error instanceof LoginError?error.reason:"unavailable"));
  }
}

async function discordJson(fetcher: typeof fetch, url: string, init: RequestInit, membership=false) {
  const res = await fetcher(url,{...init,redirect:"manual",signal:AbortSignal.timeout(6000)});
  if (res.status===429) throw new LoginError("rate");
  if (membership && (res.status===404 || res.status===403)) throw new LoginError("membership");
  if (!res.ok) throw new LoginError("discord");
  return res.json();
}

// Dependency injection is only used by tests. Routes always call the actual Discord API.
export async function callback(request: Request, fetcher: typeof fetch = (input,init) => fetch(input,init)) {
  let next="/vote", phase="state";
  const clear=headerCookie(request,OAUTH_BROWSER,"",0);
  try {
    const cfg=config(request), params=new URL(request.url).searchParams;
    const state=params.get("state") ?? "", browser=cookie(request,OAUTH_BROWSER);
    if (!tokenPattern.test(state) || !tokenPattern.test(browser)) throw new LoginError("state");
    const attempt=await first<{redirect_path:string;verifier:string}>(
      "DELETE FROM oauth_states WHERE state_hash=? AND browser_binding=? AND expires_at>unixepoch() RETURNING redirect_path,verifier",
      await digest(state),await digest(browser));
    if (!attempt) throw new LoginError("state");
    next=target(attempt.redirect_path);
    if (params.has("error")) throw new LoginError("cancelled");
    const code=params.get("code");
    if (!code || code.length>1024) throw new LoginError("code");
    phase="exchange";
    const token=z.object({access_token:z.string().min(1)}).parse(await discordJson(fetcher,API+"/oauth2/token",{
      method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",code,redirect_uri:cfg.redirect,
      client_id:cfg.client,client_secret:cfg.secret,code_verifier:attempt.verifier}).toString(),
    }));
    const headers={Authorization:"Bearer "+token.access_token};
    phase="profile";
    const user=profile.parse(await discordJson(fetcher,API+"/users/@me",{headers}));
    const admin=isAdminDiscord(user.id);
    if (next==="/admin" && !admin) throw new LoginError("admin");
    if (cfg.guild && next!=="/admin") {
      const member=z.object({roles:z.array(z.string())}).parse(await discordJson(fetcher,API+"/users/@me/guilds/"+cfg.guild+"/member",{headers},true));
      if (cfg.role && !member.roles.includes(cfg.role)) throw new LoginError("membership");
    }
    phase="admission";
    const p=await first<{id:string;discord_avatar:string|null}>("SELECT id,discord_avatar FROM participants WHERE discord_id=? AND active=1 AND can_vote=1",user.id);
    if (!p && next!=="/admin") return redirect(request,"/login?error=denied&discordId="+user.id+"&next="+encodeURIComponent(next),[clear]);
    const avatar=p ? await cacheDiscordAvatar(user.id,user.avatar,p.discord_avatar) : null;
    await revoke(request);
    const session=randomToken();
    const update=p ? [sql("UPDATE participants SET discord_username=?,discord_display_name=?,discord_avatar=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND discord_id=? AND active=1 AND can_vote=1",user.username,user.global_name??null,avatar,p.id,user.id)] : [];
    phase="session";
    const result=await batch([...update,sql("DELETE FROM sessions WHERE expires_at<=unixepoch()"),sql(
      "INSERT INTO sessions(token_hash,discord_id,created_at,expires_at,voting_verified) SELECT ?,?,unixepoch(),unixepoch()+?,? WHERE ?=1 OR EXISTS(SELECT 1 FROM participants WHERE discord_id=? AND active=1 AND can_vote=1)",
      await digest(session),user.id,age,!cfg.guild || next!=="/admin"?1:0,next==="/admin"?1:0,user.id)]);
    if (!result.at(-1)?.meta.changes) return redirect(request,"/login?error=denied&discordId="+user.id,[clear]);
    return redirect(request,next,[clear,headerCookie(request,SESSION,session,age)]);
  } catch(error) {
    if (!(error instanceof LoginError)) console.error("Discord sign-in failed",phase,error instanceof Error?error.name:"Unknown");
    return redirect(request,(next==="/admin"?"/admin/login":"/login")+"?error="+(error instanceof LoginError?error.reason:"unavailable")+(next==="/results"?"&next=%2Fresults":""),[clear]);
  }
}
