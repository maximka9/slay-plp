import { NextResponse } from "next/server";
import { z } from "zod";
import { createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson } from "@/lib/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = z.object({ email: z.string().email(), password: z.string().min(8).max(200) }).parse(await readJson<unknown>(request));
    const auth = await createAuthClient();
    const { data, error } = await auth.auth.signInWithPassword(body);
    if (error || !data.user) throw new HttpError(401, "Неверная почта или пароль");
    const { data: admin } = await createAdminClient().from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
    if (!admin) { await auth.auth.signOut(); throw new HttpError(403, "Учётная запись не является администратором"); }
    return NextResponse.json({ user: { id: data.user.id, email: data.user.email } });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Проверьте почту и пароль" }, { status: 400 });
    return jsonError(error);
  }
}
