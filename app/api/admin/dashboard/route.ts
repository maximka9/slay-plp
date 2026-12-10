import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { jsonError, privateHeaders } from "@/lib/http";
import { completion, electionSnapshot } from "@/lib/election";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const user = await requireAdmin();
    const { settings, totalParticipants, submittedBallots, keysCreated, keysIssued, nominations } = await electionSnapshot(false);
    return NextResponse.json({
      user: { email: user.email }, participants: totalParticipants, keysCreated, keysIssued,
      voted: submittedBallots, completion: completion(submittedBallots, totalParticipants), nominations,
      status: settings.voting_status, votingStatus: settings.voting_status,
      endsAt: settings.voting_ends_at, publishedAt: settings.results_published_at,
    }, { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
