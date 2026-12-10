import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

type Bucket = "avatars" | "clips";

export async function reserveUpload(db: ReturnType<typeof createAdminClient>, bucket: Bucket, path: string, durationMs: number) {
  const { error } = await db.from("storage_cleanup").insert({
    bucket, path, upload_pending: true, not_before: new Date(Date.now() + durationMs).toISOString(),
  });
  if (error) throw error;
}

export async function cleanupStorage() {
  const db = createAdminClient();
  const lease = randomUUID();
  const { data, error } = await db.rpc("claim_storage_cleanup", { p_lease: lease });
  if (error) throw error;
  let removed = 0;
  let failed = 0;
  for (const { bucket, path } of data as { bucket: Bucket; path: string }[]) {
    let success = false;
    try {
      const { error: removalError } = await db.storage.from(bucket).remove([path]);
      success = !removalError;
    } catch { /* The lease expires even when the network fails. */ }
    const queue = db.from("storage_cleanup");
    const operation = success
      ? queue.delete()
      : queue.update({ lease: null, leased_until: null, not_before: new Date(Date.now() + 5 * 60_000).toISOString() });
    const completion = await operation.eq("bucket", bucket).eq("path", path).eq("lease", lease);
    if (completion.error || !success) failed++;
    else removed++;
  }
  return { removed, failed };
}

export async function retryStorageCleanup() {
  try {
    const { failed } = await cleanupStorage();
    if (failed) console.error("Storage cleanup has pending retries");
  } catch { console.error("Storage cleanup will be retried"); }
}
