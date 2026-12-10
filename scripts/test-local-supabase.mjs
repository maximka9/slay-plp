import { execFileSync, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const shell = process.platform === "win32";
const status = execFileSync("supabase", ["status", "-o", "env"], { encoding: "utf8", shell });
const values = Object.fromEntries([...status.matchAll(/^([A-Z_]+)="([^"]*)"\r?$/gm)].map(([, key, value]) => [key, value]));
const local = new URL(values.API_URL);
if (!["localhost", "127.0.0.1"].includes(local.hostname) || local.port !== "54321") throw new Error("Expected the local test Supabase");
const anon = values.ANON_KEY ?? values.PUBLISHABLE_KEY;
const service = values.SERVICE_ROLE_KEY ?? values.SECRET_KEY;
const client = createClient(local.origin, service, { auth: { persistSession: false } });
const email = "acceptance@example.test";
const password = "Local-Test-Admin-1127!";
const pepper = "test-only-pepper-slay-plp-2026-acceptance";
const fixtureParticipant = "00000000-0000-4000-8000-000000000001";
const fixture = await client.from("participants").select("id").eq("id", fixtureParticipant).single();
if (fixture.error) throw new Error("Expected local SQL seed. Run npm run supabase:reset.");
const admin = await client.auth.admin.createUser({ email, password, email_confirm: true });
if (admin.error) throw new Error("Unable to seed the test admin. Reset the local test database first.");
const role = await client.from("admins").insert({ user_id: admin.data.user.id });
if (role.error) throw role.error;
const key = createHmac("sha256", pepper).update("LOCAL-FIXTURE-PLP-2026").digest("hex");
const issued = await client.rpc("issue_keys", { p_keys: [{ participantId: fixtureParticipant, hash: key, hint: "••••2026" }] });
if (issued.error) throw issued.error;

const directory = mkdtempSync(join(tmpdir(), "plp-acceptance-"));
const clip = join(directory, "test-clip.mp4");
try {
  execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=160x96:rate=15", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", clip], { stdio: "inherit" });
  const env = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: local.origin,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
    SUPABASE_SERVICE_ROLE_KEY: service,
    ACCESS_KEY_PEPPER: pepper,
    PARTICIPANT_SESSION_SECRET: "test-only-session-secret-slay-plp-2026",
    APP_ORIGIN: "http://localhost:3179",
    TRUST_VERCEL_PROXY: "0",
    E2E_BASE_URL: "",
    E2E_LOCAL_ACCEPTANCE: "1",
    E2E_ADMIN_EMAIL: email,
    E2E_ADMIN_PASSWORD: password,
    E2E_CLIP_PATH: clip,
  };
  for (const args of [
    ["node_modules/next/dist/bin/next", "build"],
    ["node_modules/@playwright/test/cli.js", "test", "--grep", "@integration"],
  ]) {
    const result = spawnSync(process.execPath, args, { stdio: "inherit", env });
    if (result.error) throw result.error;
    if (result.status !== 0) { process.exitCode = result.status ?? 1; break; }
  }
} finally {
  rmSync(clip, { force: true });
  // The known temporary directory contains only the generated fixture.
  const { rmdirSync } = await import("node:fs");
  rmdirSync(directory);
}
