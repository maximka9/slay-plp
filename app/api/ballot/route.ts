import { NextResponse } from "next/server";
import { requireParticipant } from "@/lib/auth/participant";
import { createAdminClient } from "@/lib/supabase/admin";
import { jsonError } from "@/lib/http";
import { clipPresentation, signedStorageUrls } from "@/lib/media";

export const dynamic = "force-dynamic";

type CandidateRow = { participant_id: string; participants: { id: string; name: string; avatar_path: string | null; active: boolean } };
type ClipRow = { id: string; title: string; description: string; source_type: "upload" | "external"; storage_path: string | null; external_url: string | null; sort_order: number };
type NominationRow = { id: string; title: string; description: string; icon: string; sort_order: number; nomination_candidates: CandidateRow[]; clips: ClipRow[] };

export async function GET() {
  try {
    const session = await requireParticipant();
    const db = createAdminClient();
    const [{ data: settings, error: settingsError }, { data: ballot, error: ballotError }, { data, error }] = await Promise.all([
      db.from("settings").select("voting_status,voting_ends_at").eq("id", true).single(),
      db.from("ballots").select("id,submitted_at").eq("participant_id", session.participantId).maybeSingle(),
      db.from("nominations").select("id,title,description,icon,sort_order,nomination_candidates(participant_id,participants!inner(id,name,avatar_path,active)),clips(id,title,description,source_type,storage_path,external_url,sort_order)")
        .eq("active", true).order("sort_order").order("sort_order", { referencedTable: "clips" }),
    ]);
    if (settingsError || ballotError || error) throw settingsError ?? ballotError ?? error;
    const rows = (data ?? []) as unknown as NominationRow[];
    const avatarUrls = await signedStorageUrls("avatars", [session.avatarPath, ...rows.flatMap(n => n.nomination_candidates.map(c => c.participants.avatar_path))]);

    const nominations = await Promise.all(rows.map(async n => ({
      id: n.id, title: n.title, description: n.description, icon: n.icon,
      candidates: n.nomination_candidates.filter(c => c.participants.active && c.participants.id !== session.participantId).map(c => ({ id: c.participants.id, name: c.participants.name, avatarUrl: c.participants.avatar_path ? avatarUrls.get(c.participants.avatar_path) ?? null : null })),
      clips: await Promise.all(n.clips.map(async c => ({ id: c.id, title: c.title, description: c.description, media: c.source_type === "upload" ? { kind: "upload", url: `/api/clips/${c.id}`, preview: null } : await clipPresentation(c.external_url) }))),
    })));
    return NextResponse.json({
      participant: { id: session.participantId, name: session.name, avatarUrl: session.avatarPath ? avatarUrls.get(session.avatarPath) ?? null : null },
      hasVoted: Boolean(ballot),
      votingStatus: settings.voting_status === "open" && settings.voting_ends_at && new Date(settings.voting_ends_at).getTime() <= Date.now() ? "closed" : settings.voting_status,
      nominations,
    }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) { return jsonError(error); }
}
