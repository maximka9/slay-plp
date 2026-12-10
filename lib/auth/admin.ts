import { createAuthClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { HttpError } from "@/lib/http";

export async function requireAdmin() {
  const auth = await createAuthClient();
  const { data: { user }, error } = await auth.auth.getUser();
  if (error || !user) throw new HttpError(401, "Требуется вход администратора");
  const { data, error: roleError } = await createAdminClient().from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
  if (roleError) throw roleError;
  if (!data) throw new HttpError(403, "Нет прав администратора");
  return user;
}
