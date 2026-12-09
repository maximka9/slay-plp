import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const user = await requireAdmin();
    const db = createAdminClient();
    const [participants, keys, activeKeys, ballots, settings, nominations] = await Promise.all([
      db.from("participants").select("id", { count: "exact", head: true }).eq("active", true),
      db.from("access_keys").select("id", { count: "exact", head: true }),
      db.from("access_keys").select("id", { count: "exact", head: true }).eq("status", "active"),
      db.from("ballots").select("id", { count: "exact", head: true }),
      db.from("settings").select("voting_status,voting_ends_at,results_published_at").eq("id", true).single(),
      db.from("nominations").select("id", { count: "exact", head: true }).eq("active", true),
    ]);
    const total = participants.count ?? 0; const voted = ballots.count ?? 0;
    return NextResponse.json({ user: { email: user.email }, participants: total, keysCreated: keys.count ?? 0, keysIssued: activeKeys.count ?? 0, voted, voters: voted, votedCount: voted, completion: total ? Math.round(voted / total * 100) : 0, nominations: nominations.count ?? 0, status: settings.data?.voting_status, votingStatus: settings.data?.voting_status, endsAt: settings.data?.voting_ends_at, publishedAt: settings.data?.results_published_at });
  } catch (error) { return jsonError(error); }
}
