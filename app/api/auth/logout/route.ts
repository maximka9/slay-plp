import { NextResponse } from "next/server";
import { assertSameOrigin, jsonError } from "@/lib/http";
import { clearParticipantSession } from "@/lib/auth/participant";

export async function POST(request: Request) {
  try { assertSameOrigin(request); await clearParticipantSession(); return NextResponse.json({ ok: true }); }
  catch (error) { return jsonError(error); }
}
