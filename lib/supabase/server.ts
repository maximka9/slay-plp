import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";

export async function createAuthClient() {
  const store = await cookies();
  const env = publicEnv();
  return createServerClient(env.url, env.key, {
    cookieOptions: { secure: process.env.NODE_ENV === "production", sameSite: "lax" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (items) => {
        try {
          items.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch { /* Server Components cannot set cookies. */ }
      },
    },
  });
}
