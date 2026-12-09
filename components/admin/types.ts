/* eslint-disable @typescript-eslint/no-explicit-any */
export type Id = string;

export type Participant = {
  id: Id;
  name: string;
  avatarPath?: string | null;
  avatar_url?: string | null;
  avatarUrl?: string | null;
  active?: boolean;
  createdAt?: string;
  accessKeyCount?: number;
  keyCount?: number;
};

export type Candidate = Participant & { candidateId?: Id };

export type Nomination = {
  id: Id;
  title: string;
  description?: string;
  icon?: string;
  sortOrder?: number;
  active?: boolean;
  candidates?: Candidate[];
  candidateIds?: Id[];
};

export type AccessKey = {
  id: Id;
  participantId?: Id;
  participant?: Participant | null;
  participantName?: string;
  displayHint?: string;
  status: "active" | "revoked" | string;
  lastUsedAt?: string | null;
  used?: boolean;
  votedAt?: string | null;
  createdAt?: string;
  rawKey?: string;
};

export type Clip = {
  id: Id;
  nominationId: Id;
  participantId?: Id | null;
  title: string;
  description?: string;
  externalUrl?: string | null;
  storagePath?: string | null;
  sourceType?: "external" | "upload" | string;
  sortOrder?: number;
};

export type VotingState = {
  status: "preparation" | "open" | "closed" | "published" | string;
  endsAt?: string | null;
  resultsPublishedAt?: string | null;
  totalBallots?: number;
  submittedBallots?: number;
  completionPercent?: number;
  results?: ResultRow[];
};

export type ResultRow = {
  nominationId?: Id;
  nominationTitle?: string;
  title?: string;
  winner?: Participant | null;
  winnerName?: string | null;
  winnerVotes?: number;
  totalVotes?: number;
  candidates?: Array<Participant & { votes?: number; voteCount?: number; percentage?: number }>;
};

export function unwrap<T = unknown>(payload: any, key?: string): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    payload = payload.data;
  }
  if (key && payload && typeof payload === "object" && key in payload) return payload[key] as T;
  return payload as T;
}

export function arrayFrom<T = any>(payload: any, keys: string[] = []): T[] {
  const value = unwrap<any>(payload);
  if (Array.isArray(value)) return value;
  for (const key of keys) {
    if (value && Array.isArray(value[key])) return value[key];
  }
  return [];
}

export function asParticipant(value: any): Participant {
  return {
    ...value,
    avatarPath: value?.avatarPath ?? value?.avatar_path ?? null,
    avatarUrl: value?.avatarUrl ?? value?.avatar_url ?? value?.avatar_path ?? null,
    accessKeyCount: value?.accessKeyCount ?? value?.keyCount ?? value?.access_key_count ?? value?.access_keys?.length,
  };
}

export function asNomination(value: any): Nomination {
  const links = Array.isArray(value?.nomination_candidates) ? value.nomination_candidates : [];
  return {
    ...value,
    sortOrder: value?.sortOrder ?? value?.sort_order ?? 0,
    candidates: Array.isArray(value?.candidates) ? value.candidates.map(asParticipant) : links.map((item: any) => asParticipant(item.participants ?? item.participant)).filter((item: any) => item?.id),
    candidateIds: value?.candidateIds ?? value?.candidate_ids ?? links.map((item: any) => item.participant_id),
  };
}

export function asKey(value: any): AccessKey {
  return {
    ...value,
    participantId: value?.participantId ?? value?.participant_id,
    participantName: value?.participantName ?? value?.participant?.name ?? value?.participants?.name,
    displayHint: value?.displayHint ?? value?.display_hint,
    lastUsedAt: value?.lastUsedAt ?? value?.last_used_at ?? null,
    used: Boolean(value?.used),
    votedAt: value?.votedAt ?? value?.voted_at ?? null,
    createdAt: value?.createdAt ?? value?.created_at,
    rawKey: value?.rawKey ?? value?.key,
  };
}

export function asClip(value: any): Clip {
  return {
    ...value,
    nominationId: value?.nominationId ?? value?.nomination_id,
    participantId: value?.participantId ?? value?.participant_id ?? null,
    externalUrl: value?.externalUrl ?? value?.external_url ?? null,
    storagePath: value?.storagePath ?? value?.storage_path ?? null,
    sourceType: value?.sourceType ?? value?.source_type,
    sortOrder: value?.sortOrder ?? value?.sort_order ?? 0,
  };
}

export function asVoting(value: any): VotingState {
  const root = unwrap<any>(value) ?? {};
  const settings = root.settings ?? root;
  return {
    ...root,
    status: settings.status ?? settings.voting_status ?? root.status ?? "preparation",
    endsAt: settings.endsAt ?? settings.voting_ends_at ?? root.endsAt ?? null,
    resultsPublishedAt: settings.resultsPublishedAt ?? settings.results_published_at ?? null,
    submittedBallots: root.submittedBallots ?? root.voters?.length ?? 0,
    results: Array.isArray(root.results) ? root.results.map((result: any) => {
      const candidates = Array.isArray(result.candidates) ? result.candidates.map((candidate: any) => ({ ...asParticipant(candidate), votes: candidate.votes ?? candidate.voteCount ?? 0 })) : [];
      const max = candidates.length ? Math.max(...candidates.map((candidate: any) => candidate.votes ?? 0)) : 0;
      const winners = candidates.filter((candidate: any) => (candidate.votes ?? 0) === max);
      return { ...result, nominationId: result.nominationId ?? result.id, nominationTitle: result.nominationTitle ?? result.title, winner: winners.length === 1 && max > 0 ? winners[0] : null, winnerVotes: winners.length === 1 ? max : 0, totalVotes: candidates.reduce((sum: number, candidate: any) => sum + (candidate.votes ?? 0), 0), candidates };
    }) : [],
  };
}

export async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const text = await response.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok) {
    const message = payload?.error ?? payload?.message ?? (typeof payload === "string" ? payload : response.statusText);
    const error = new Error(message || `Ошибка запроса (${response.status})`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return payload as T;
}

export function jsonBody(value: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) };
}

export function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function initials(name = "?") {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}
