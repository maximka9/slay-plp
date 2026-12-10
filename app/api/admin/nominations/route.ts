import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSameOrigin, databaseError, jsonError, readJson } from "@/lib/http";

const schema = z.object({ title: z.string().trim().min(1).max(100), description: z.string().trim().max(1000).default(""), icon: z.string().trim().min(1).max(40).default("trophy"), sortOrder: z.number().int().optional() });

export async function GET() {
  try { await requireAdmin(); const { data, error } = await createAdminClient().from("nominations").select("id,title,description,icon,sort_order,active,created_at,nomination_candidates(participant_id),clips(id)").order("sort_order"); if (error) throw databaseError(error); return NextResponse.json({ nominations: (data ?? []).map(n => ({ ...n, candidateIds: n.nomination_candidates.map(c => c.participant_id) })) }); }
  catch (error) { return jsonError(error); }
}
export async function POST(request: Request) {
  try { assertSameOrigin(request); await requireAdmin(); const input = schema.parse(await readJson<unknown>(request)); const db = createAdminClient(); let order = input.sortOrder; if (order === undefined) { const { data, error: orderError } = await db.from("nominations").select("sort_order").order("sort_order", { ascending: false }).limit(1).maybeSingle(); if (orderError) throw orderError; order = (data?.sort_order ?? 0) + 10; } const { data, error } = await db.from("nominations").insert({ title: input.title, description: input.description, icon: input.icon, sort_order: order }).select().single(); if (error) throw databaseError(error); return NextResponse.json({ nomination: data }, { status: 201 }); }
  catch (error) { return jsonError(error); }
}
