import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { listAssistants } from "@/lib/vapi";

// Only the assistants built for this app. The rest in the Vapi account belong to the
// sheet engine ("Golden Template …", "OLD …", "VM/SMS ONLY") or aren't ready
// ("DO NOT USE YET - …"), and picking one here would call with the wrong script.
const WEB_APP_PREFIX = "web app";

export async function GET() {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const all = await listAssistants();
    const webApp = all.filter((a) => a.name.trim().toLowerCase().startsWith(WEB_APP_PREFIX));
    // If none are named that way (renamed in Vapi?), fall back to the full list rather
    // than leaving the operator with an empty dropdown.
    return NextResponse.json({ assistants: webApp.length ? webApp : all, filtered: webApp.length > 0 });
  } catch (e) {
    return NextResponse.json({ assistants: [], error: e instanceof Error ? e.message : String(e) });
  }
}
