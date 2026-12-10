import { revoke, headerCookie, SESSION } from "@/lib/auth/session";
import { assertSameOrigin, jsonError, privateHeaders } from "@/lib/http";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await revoke(request);
    return Response.json({ ok:true },{ headers:{...privateHeaders,"Set-Cookie":headerCookie(request,SESSION,"",0)} });
  } catch(error) { return jsonError(error); }
}
