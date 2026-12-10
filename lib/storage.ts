import { all, first, run } from "@/lib/db";
import { platform } from "@/lib/env";
import { checkSize, HttpError } from "@/lib/http";

export const avatarMax=4*1024**2;
const imageExt: Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
const videoExt: Record<string,string>={"video/mp4":"mp4","video/webm":"webm"};
const latin=(bytes:Uint8Array,start:number,length:number)=>String.fromCharCode(...bytes.slice(start,start+length));
function signature(bytes:Uint8Array,type:string) {
  switch(type) {
    case "image/jpeg": return bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    case "image/png": return latin(bytes,0,8)==="\x89PNG\r\n\x1a\n";
    case "image/webp": return latin(bytes,0,4)==="RIFF" && latin(bytes,8,4)==="WEBP";
    case "video/mp4": return latin(bytes,4,4)==="ftyp";
    case "video/webm": return latin(bytes,0,4)==="\x1a\x45\xdf\xa3" && latin(bytes,0,64).includes("webm");
    default:return false;
  }
}

export async function multipart(request:Request,max=avatarMax+64*1024) {
  checkSize(request,max);
  if (!request.headers.get("content-length")) throw new HttpError(411,"Укажите размер формы");
  try { return await request.formData(); } catch { throw new HttpError(400,"Некорректная форма"); }
}
export async function avatar(file:FormDataEntryValue|null) {
  if(file===null || file instanceof File && !file.size) return null;
  if(!(file instanceof File) || !imageExt[file.type]) throw new HttpError(400,"Допустимы JPG, PNG и WebP");
  if(file.size>avatarMax) throw new HttpError(413,"Аватар должен быть не больше 4 МиБ");
  if(!signature(new Uint8Array(await file.slice(0,64).arrayBuffer()),file.type)) throw new HttpError(400,"Сигнатура изображения не совпадает с форматом");
  const key=`avatars/${crypto.randomUUID()}.${imageExt[file.type]}`;
  await run("INSERT INTO storage_cleanup(object_key,not_before) VALUES(?,unixepoch()+900)",key);
  await platform().MEDIA.put(key,file.stream(),{httpMetadata:{contentType:file.type}});
  return key;
}

export async function cacheDiscordAvatar(id:string,hash:string|null|undefined,previous:string|null) {
  if(!hash) return null;
  const key=`avatars/discord-${id}-${hash}-`;
  if(previous?.startsWith(key)) return previous;
  try {
    const response=await fetch(`https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=256`,{redirect:"manual",signal:AbortSignal.timeout(2500)});
    if(!response.ok || !response.body) return previous;
    const length=Number(response.headers.get("content-length"));
    if(!Number.isSafeInteger(length)||length<8||length>512*1024) { void response.body.cancel();return previous; }
    const object=key+crypto.randomUUID()+".png";
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.length!==length||!signature(bytes,"image/png"))return previous;
    await run("INSERT INTO storage_cleanup(object_key,not_before) VALUES(?,unixepoch()+900)",object);
    await platform().MEDIA.put(object,bytes,{httpMetadata:{contentType:"image/png"}});
    return object;
  } catch { return previous; }
}

export async function uploadClip(request:Request,nomination:string,owner:string,max:number) {
  checkSize(request,max);
  const length=Number(request.headers.get("content-length")), type=request.headers.get("content-type") ?? "";
  if(!videoExt[type]) throw new HttpError(400,"Разрешены только MP4 и WebM");
  if(!Number.isSafeInteger(length)||length<12||!request.body) throw new HttpError(411,"Укажите размер видео");
  const reader=request.body.getReader();
  const header=new Uint8Array(64); const chunks:Uint8Array[]=[];
  let offset=0;
  try {
    while(offset<Math.min(64,length)){
      const part=await reader.read();
      if(part.done)break;
      chunks.push(part.value);
      header.set(part.value.subarray(0,64-offset),offset);
      offset+=Math.min(part.value.length,64-offset);
    }
    if(!signature(header,type)) throw new HttpError(400,"Сигнатура файла не соответствует формату видео");
    const path=`clips/${crypto.randomUUID()}.${videoExt[type]}`;
    await run("INSERT INTO storage_cleanup(object_key,not_before,upload_owner,nomination_id) VALUES(?,unixepoch()+900,?,?)",path,owner,nomination);
    const fixed=new FixedLengthStream(length);
    const input=new ReadableStream<Uint8Array>({
      async pull(controller) {
        const chunk=chunks.shift();
        if(chunk){controller.enqueue(chunk);return;}
        const part=await reader.read();
        if(part.done)controller.close();else controller.enqueue(part.value);
      },
      cancel:()=>reader.cancel(),
    });
    const [object]=await Promise.all([platform().MEDIA.put(path,fixed.readable,{httpMetadata:{contentType:type}}),input.pipeTo(fixed.writable)]);
    if(!object || object.size!==length) throw new HttpError(400,"Видео не загружено полностью");
    return path;
  } catch(error) { void reader.cancel().catch(()=>undefined);throw error; }
}

export async function validateClipUpload(key:string,nomination:string,owner:string,max:number) {
  const grant=await first("SELECT 1 FROM storage_cleanup WHERE object_key=? AND nomination_id=? AND upload_owner=? AND lease IS NULL AND not_before>unixepoch()",key,nomination,owner);
  if(!grant) throw new HttpError(409,"Разрешение на загрузку истекло");
  const object=await platform().MEDIA.head(key);
  if(!object || object.size<12 || object.size>max || !videoExt[object.httpMetadata?.contentType??""]) throw new HttpError(400,"Загруженное видео не прошло проверку");
}

export async function cleanupStorage() {
  const lease=crypto.randomUUID();
  const rows=await all<{object_key:string}>(`UPDATE storage_cleanup SET lease=?,lease_until=unixepoch()+300,upload_owner=NULL
  WHERE object_key IN (SELECT q.object_key FROM storage_cleanup q WHERE not_before<=unixepoch()
  AND (lease_until IS NULL OR lease_until<=unixepoch())
  AND NOT EXISTS(SELECT 1 FROM participants WHERE avatar_object_key=q.object_key OR discord_avatar=q.object_key)
  AND NOT EXISTS(SELECT 1 FROM clips WHERE object_key=q.object_key OR thumbnail_object_key=q.object_key)
  AND NOT EXISTS(SELECT 1 FROM published_media WHERE object_key=q.object_key) ORDER BY not_before LIMIT 20)
  RETURNING object_key`,lease);
  let removed=0,failed=0;
  for(const {object_key:key} of rows) {
    try { await platform().MEDIA.delete(key); await run("DELETE FROM storage_cleanup WHERE object_key=? AND lease=?",key,lease);removed++; }
    catch { failed++; }
  }
  return {removed,failed};
}

export async function serveObject(request:Request,key:string) {
  const bucket=platform().MEDIA, object=await bucket.head(key);
  if(!object)throw new HttpError(404,"Файл недоступен");
  const headers=new Headers({"Accept-Ranges":"bytes","Content-Type":object.httpMetadata?.contentType??"application/octet-stream",
    "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","ETag":object.httpEtag});
  const range=request.headers.get("range");
  let offset=0,end=object.size-1,status=200;
  if(range){
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(match && match[1]){offset=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
    else if(match && Number(match[2])>0)offset=Math.max(0,object.size-Number(match[2]));
    else offset=object.size;
    if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(end)||offset>end||offset>=object.size){
      headers.set("Content-Range",`bytes */${object.size}`);
      return new Response(null,{status:416,headers});
    }
    status=206; headers.set("Content-Range",`bytes ${offset}-${end}/${object.size}`);
  }
  const length=end-offset+1;
  headers.set("Content-Length",String(length));
  if(request.method==="HEAD")return new Response(null,{status,headers});
  const body=await bucket.get(key,status===206?{range:{offset,length}}:undefined);
  if(!body)throw new HttpError(404,"Файл недоступен");
  return new Response(body.body,{status,headers});
}
