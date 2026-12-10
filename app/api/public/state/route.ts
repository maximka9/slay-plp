import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = createAdminClient();
    const [{ data: settings, error }, { count, error: countError }] = await Promise.all([
      db.from("settings").select("voting_status,voting_ends_at").eq("id", true).single(),
      db.from("nominations").select("id", { count: "exact", head: true }).eq("active", true),
    ]);
    if (error || countError) throw error ?? countError;
    const ended = settings.voting_status === "open" && settings.voting_ends_at && new Date(settings.voting_ends_at).getTime() <= Date.now();
    return NextResponse.json({ status: ended ? "closed" : settings.voting_status, endsAt: settings.voting_ends_at, nominationsCount: count ?? 0 }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
