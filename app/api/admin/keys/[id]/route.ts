import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, jsonError, readJson, privateHeaders, databaseError } from "@/lib/http";
import { generateAccessKey, hashAccessKey } from "@/lib/auth/participant";
type Context = { params: Promise<{ id: string }> };
export async function PATCH(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const id = z.string().uuid().parse((await context.params).id);
    const { action } = z.object({ action: z.enum(["revoke", "reissue"]) }).parse(await readJson<unknown>(request));
    const rawKey = action === "reissue" ? generateAccessKey() : null;
    const displayHint = rawKey ? `••••${rawKey.slice(-4)}` : null;
    const { data, error } = await createAdminClient().rpc("change_key", {
      p_id: id, p_action: action, p_hash: rawKey ? hashAccessKey(rawKey) : null, p_hint: displayHint,
    });
    if (error) throw databaseError(error);
    return NextResponse.json(rawKey ? { key: { ...data, key: rawKey, rawKey, displayHint } } : { ok: true }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    const id = z.string().uuid().parse((await context.params).id);
    const { error } = await createAdminClient().rpc("change_key", { p_id: id, p_action: "delete" });
    if (error) throw databaseError(error);
    return NextResponse.json({ ok: true });
  } catch (error) { return jsonError(error); }
}
