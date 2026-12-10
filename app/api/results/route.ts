import { NextResponse } from "next/server";
import { jsonError, privateHeaders } from "@/lib/http";
import { signedStorageUrls } from "@/lib/media";
import { requireParticipant } from "@/lib/auth/participant";
import { electionSnapshot, formatResults } from "@/lib/election";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await requireParticipant();
    const snapshot = await electionSnapshot(true);
    const avatars = await signedStorageUrls("avatars", snapshot.results.flatMap(r => r.candidates.map(c => c.avatar_path)), 900);
    return NextResponse.json({ publishedAt: snapshot.publishedAt, results: formatResults(snapshot.results, avatars) }, { headers: privateHeaders });
  } catch (error) {
    const response = jsonError(error);
    response.headers.set("Cache-Control", privateHeaders["Cache-Control"]);
    return response;
  }
}
