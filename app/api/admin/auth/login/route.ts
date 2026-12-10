import { NextResponse } from "next/server";
import { z } from "zod";
import { createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, HttpError, jsonError, readJson, privateHeaders } from "@/lib/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = z.object({ email: z.string().email(), password: z.string().min(8).max(200) }).parse(await readJson<unknown>(request));
    const auth = await createAuthClient();
    const { data, error } = await auth.auth.signInWithPassword(body);
    if (error && error.status !== 400 && error.status !== 401) throw error;
    if (!data.user) throw new HttpError(401, "Неверная почта или пароль");
    const { data: admin, error: roleError } = await createAdminClient().from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
    if (!admin) {
      const logout = await auth.auth.signOut({ scope: "local" });
      if (roleError || logout.error) throw roleError ?? logout.error;
      throw new HttpError(403, "Учётная запись не является администратором"); }
    return NextResponse.json({ user: { id: data.user.id, email: data.user.email } }, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Проверьте почту и пароль" }, { status: 400 });
    return jsonError(error);
  }
}
