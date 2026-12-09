import { NextResponse } from "next/server";
import { createAuthClient } from "@/lib/supabase/server";
import { assertSameOrigin, jsonError } from "@/lib/http";

export async function POST(request: Request) {
  try { assertSameOrigin(request); await (await createAuthClient()).auth.signOut(); return NextResponse.json({ ok: true }); }
  catch (error) { return jsonError(error); }
}
