import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin";
import { jsonError, privateHeaders } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  try {
    await requireAdmin();
    const { data, error } = await createAdminClient().rpc("export_election");
    if (error) throw error;
    return NextResponse.json(data, { headers: { ...privateHeaders, "Content-Disposition": 'attachment; filename="slay-plp-export.json"' } });
  } catch (error) { return jsonError(error); }
}
