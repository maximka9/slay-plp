import { NextResponse } from "next/server";
import { z } from "zod";
import { requireParticipant } from "@/lib/auth/participant";
import { createAdminClient } from "@/lib/supabase/admin";
import { HttpError, jsonError, privateHeaders } from "@/lib/http";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireParticipant();
    const id = z.string().uuid().parse((await context.params).id);
    const db = createAdminClient();
    const clip = await db.from("clips").select("storage_path,nominations!inner(active)").eq("id", id).eq("nominations.active", true).maybeSingle();
    if (clip.error) throw clip.error;
    if (!clip.data?.storage_path) throw new HttpError(404, "Клип недоступен");
    const { data, error } = await db.storage.from("clips").createSignedUrl(clip.data.storage_path, 3600);
    if (error) throw error;
    return NextResponse.json({ url: data.signedUrl }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
