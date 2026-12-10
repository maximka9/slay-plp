import { ZodError } from "zod";
import { appOrigin } from "@/lib/env";

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export const privateHeaders = { "Cache-Control": "private, no-store, max-age=0" };
export function jsonError(error: unknown) {
  const mapped = databaseError(error);
  if (mapped instanceof HttpError) return Response.json({error:mapped.message},{status:mapped.status,headers:privateHeaders});
  if (error instanceof ZodError) return Response.json({error:"Некорректные данные запроса"},{status:400,headers:privateHeaders});
  console.error("Unhandled API error");
  return Response.json({error:"Внутренняя ошибка сервера"},{status:500,headers:privateHeaders});
}
export function assertSameOrigin(request: Request) {
  if (request.headers.get("origin") !== appOrigin(request)) throw new HttpError(403,"Недопустимый источник запроса");
}
export function checkSize(request: Request, max: number) {
  const length=request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length)>max)) throw new HttpError(413,"Запрос превышает допустимый размер");
}
export async function readJson<T>(request: Request): Promise<T> {
  const max=64*1024;
  checkSize(request,max);
  const reader=request.body?.getReader();
  if (!reader) throw new HttpError(400,"Некорректный JSON");
  const decoder=new TextDecoder();
  let length=0, text="";
  for (;;) {
    const chunk=await reader.read();
    if (chunk.done) break;
    length+=chunk.value.byteLength;
    if(length>max) { void reader.cancel(); throw new HttpError(413,"Запрос превышает допустимый размер"); }
    text+=decoder.decode(chunk.value,{stream:true});
  }
  try { return JSON.parse(text+decoder.decode()) as T; } catch { throw new HttpError(400,"Некорректный JSON"); }
}
export function databaseError(error: unknown) {
  if (!(error instanceof Error) || error instanceof HttpError) return error;
  const code: Record<string,[number,string]> = {
    NOMINATIONS_FROZEN:[409,"После открытия можно менять только порядок номинаций"],
    CANDIDATES_FROZEN:[409,"Список кандидатов зафиксирован"],
    DISCORD_LINK_FROZEN:[409,"Привязку Discord нельзя изменить в текущем состоянии"],
    INVALID_TRANSITION:[409,"Этот переход недоступен"],
    VOTING_NOT_OPEN:[409,"Голосование сейчас закрыто"],
    ACCESS_DENIED:[403,"У вас нет права голоса"],
    SELF_VOTE_FORBIDDEN:[400,"Нельзя голосовать за себя"],
    INVALID_CANDIDATE:[400,"Выбран недопустимый кандидат"],
    UPLOAD_EXPIRED:[409,"Срок загрузки истёк. Загрузите файл заново"],
    "UNIQUE constraint failed: ballots.participant_id":[409,"Вы уже отправили голоса"],
    "UNIQUE constraint failed: participants.discord_id":[409,"Discord ID уже привязан"],
    "FOREIGN KEY constraint failed":[409,"Запись связана с другими данными"],
  };
  for (const [pattern,[status,message]] of Object.entries(code)) if(error.message.includes(pattern)) return new HttpError(status,message);
  return error;
}
