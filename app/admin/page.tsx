import AdminShell from "@/components/admin/AdminShell";
import { maxClipBytes } from "@/lib/env";

export const dynamic = "force-dynamic";

export default function AdminPage() {
  return <AdminShell videoLimit={maxClipBytes()} />;
}
