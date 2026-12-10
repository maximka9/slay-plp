import { createAdminClient } from "@/lib/supabase/admin";
import { HttpError } from "@/lib/http";

type Candidate = { id: string; name: string; avatar_path: string | null; votes: number; percentage: number };
type Result = { id: string; title: string; description: string; icon: string; totalVotes: number; candidates: Candidate[] };
type Snapshot = {
  locked?: boolean;
  settings: { voting_status: string; voting_ends_at: string | null; results_published_at: string | null };
  publishedAt: string | null;
  results: Result[];
  voters: unknown[];
  submittedBallots: number;
  totalParticipants: number;
  keysCreated: number;
  keysIssued: number;
  nominations: number;
};

export async function electionSnapshot(isPublic: boolean) {
  const { data, error } = await createAdminClient().rpc("election_snapshot", { p_public: isPublic });
  if (error) throw error;
  if (!data) throw new Error("Election settings missing");
  const snapshot = data as Snapshot;
  if (snapshot.locked) throw new HttpError(403, "Результаты ещё не опубликованы");
  return snapshot;
}

export function formatResults(results: Result[], avatars = new Map<string, string>()) {
  return results.map(result => {
    const candidates = result.candidates.map(({ avatar_path, ...candidate }) => ({
      ...candidate, avatarUrl: avatar_path ? avatars.get(avatar_path) ?? null : null,
    }));
    const max = candidates[0]?.votes ?? 0;
    const winners = max > 0 ? candidates.filter(c => c.votes === max) : [];
    return { ...result, nominationId: result.id, nominationTitle: result.title, candidates, winners, tie: winners.length > 1, winner: winners.length === 1 ? winners[0] : null, winnerVotes: max };
  });
}

export function completion(ballots: number, participants: number) {
  return participants ? Math.round(100 * ballots / participants) : 0;
}
