import { NextResponse } from "next/server";
import { resolveViewer } from "@/lib/auth";
import { listAssistants, callingNumber } from "@/lib/vapi";
import { listSmsNumbers, fromNumber, twilioConfigured, ALLOWED_SMS_NUMBERS, ukOnlyNumber } from "@/lib/twilio";

// Metadata for the Ortus Outreach desktop app's "Automated Dialer" form:
// the assistants it can pick and the Twilio numbers it can send from. A NEW,
// token-gated endpoint (resolveViewer accepts the app's shared bearer token) so
// the session-only /api/assistants and /api/sms-numbers routes stay untouched.
const WEB_APP_PREFIX = "web app"; // same filter as /api/assistants

export async function GET(req: Request) {
  if (!(await resolveViewer(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const [assistants, liveNumbers, callFrom] = await Promise.all([
    listAssistants().catch(() => []),
    twilioConfigured() ? listSmsNumbers().catch(() => []) : Promise.resolve([]),
    callingNumber().catch(() => ""),
  ]);
  // Live Twilio can be slow or throttled (then listSmsNumbers is empty); fall back to the
  // same configured set the web app's picker offers, so the app always lists the senders.
  const numbers = liveNumbers.length
    ? liveNumbers
    : ALLOWED_SMS_NUMBERS.map((phone) => ({ phone, label: "", ukOnly: ukOnlyNumber(phone) }));
  const webApp = assistants.filter((a) => a.name.trim().toLowerCase().startsWith(WEB_APP_PREFIX));
  return NextResponse.json({
    assistants: (webApp.length ? webApp : assistants).map((a) => ({ id: a.id, name: a.name })),
    numbers,
    defaultFrom: fromNumber(),
    // The single number AI calls are placed from (VM/SMS uses the chosen sender).
    callFrom,
  });
}
