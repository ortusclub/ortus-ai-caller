import { after, NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { kvCached, kvSetJson } from "@/lib/db";
import { listAssistants, type VapiAssistant } from "@/lib/vapi";

// Only the assistants built for this app. The rest in the Vapi account belong to the
// sheet engine ("Golden Template …", "OLD …", "VM/SMS ONLY") or aren't ready
// ("DO NOT USE YET - …"), and picking one here would call with the wrong script.
const WEB_APP_PREFIX = "web app";

const CACHE_KEY = "vapi_assistants";
const TTL_MS = 10 * 60_000;

function pick(all: VapiAssistant[]) {
  const webApp = all.filter((a) => a.name.trim().toLowerCase().startsWith(WEB_APP_PREFIX));
  // If none are named that way (renamed in Vapi?), fall back to the full list rather
  // than leaving the operator with an empty dropdown.
  return webApp.length ? webApp : all;
}

async function refresh(): Promise<VapiAssistant[]> {
  const all = await listAssistants();
  await kvSetJson(CACHE_KEY, all);
  return pick(all);
}

export async function GET() {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  // Listing assistants at Vapi takes seconds, and this blocks the start panel.
  const { value, stale } = await kvCached<VapiAssistant[]>(CACHE_KEY, TTL_MS);
  if (value?.length) {
    if (stale) after(() => refresh().catch((e) => console.error("assistants refresh", e)));
    return NextResponse.json({ assistants: pick(value) });
  }
  try {
    return NextResponse.json({ assistants: await refresh() });
  } catch (e) {
    return NextResponse.json({ assistants: [], error: e instanceof Error ? e.message : String(e) });
  }
}
