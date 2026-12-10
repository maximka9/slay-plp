import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function jsonError(error: unknown) {
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ error: "Некорректные данные запроса" }, { status: 400 });
  console.error("Unhandled API error");
  return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const configured = process.env.APP_ORIGIN;
  if (!configured && process.env.NODE_ENV === "production") throw new HttpError(503, "APP_ORIGIN не настроен");
  const expected = new URL(configured ?? request.url).origin;
  if (!origin || origin !== expected) throw new HttpError(403, "Недопустимый источник запроса");
}

export async function readJson<T>(request: Request): Promise<T> {
  try { return await request.json() as T; }
  catch { throw new HttpError(400, "Некорректный JSON"); }
}

export const privateHeaders = { "Cache-Control": "private, no-store, max-age=0" };

export function databaseError(error: { code?: string; message: string }) {
  const messages: Record<string, string> = {
    NOT_FOUND: "Запись не найдена", INVALID_PARTICIPANT: "Участник недоступен",
    KEY_CONFLICT: "У участника уже есть действующий ключ",
    CANDIDATE_HAS_VOTES: "Нельзя удалить кандидата, получившего голоса",
    CANDIDATES_FROZEN: "Список кандидатов зафиксирован",
    NOMINATIONS_FROZEN: "После открытия можно менять только порядок номинаций",
  };
  if (error.message in messages) return new HttpError(error.message === "NOT_FOUND" ? 404 : 409, messages[error.message]);
  if (error.code === "23505") return new HttpError(409, "Активный или такой же ключ уже существует");
  if (error.code === "23503") return new HttpError(409, "Запись связана с другими данными");
  return error;
}
