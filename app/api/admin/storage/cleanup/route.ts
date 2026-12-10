import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { assertSameOrigin, jsonError, privateHeaders } from "@/lib/http";
import { cleanupStorage } from "@/lib/storage-cleanup";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireAdmin();
    return NextResponse.json(await cleanupStorage(), { headers: privateHeaders });
  } catch (error) { return jsonError(error); }
}
