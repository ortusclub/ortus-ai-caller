import { NextResponse } from "next/server";
import { resolveUserEmail, isAdmin, ownsCampaign } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { testCall } from "@/lib/engine";
import { checkPhone } from "@/lib/phone";

export const maxDuration = 60;

/**
 * One-off call/text to the operator's own number, using the campaign's details and the
 * settings currently chosen on the start step. Touches no leads and no campaign stats.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/campaigns/[id]/test">) {
  // Accept the desktop app's token too (same as the create/edit/action routes).
  const email = await resolveUserEmail(req);
  if (!email) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const campaign = await getCampaign(id);
  if (!campaign || !ownsCampaign({ email, admin: isAdmin(email) }, campaign))
    return NextResponse.json({ error: "not found" }, { status: 404 });

  const body = (await req.json().catch(() => null)) as {
    firstName?: string;
    phone?: string;
    email?: string;
    callMode?: "ai" | "missed_call";
    smsFromNumber?: string;
    assistantId?: string;
    smsEnabled?: boolean;
    smsTemplate?: string;
    voicemailEnabled?: boolean;
  } | null;
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });

  const phone = checkPhone(body.phone);
  if (!phone.ok) return NextResponse.json({ error: `Test number: ${phone.error}` }, { status: 400 });

  const callMode = body.callMode === "missed_call" ? "missed_call" : "ai";
  const assistantId = body.assistantId || campaign.assistant_id || "";
  if (callMode === "ai" && !assistantId) return NextResponse.json({ error: "Pick an assistant first" }, { status: 400 });

  try {
    const result = await testCall({
      // Use the number currently chosen on screen, not whatever was last saved.
      campaign: {
        ...campaign,
        sms_from_number: body.smsFromNumber || campaign.sms_from_number,
        // The voicemail choice on screen, when the page sends one.
        ...(typeof body.voicemailEnabled === "boolean" ? { voicemail_enabled: body.voicemailEnabled } : {}),
      },
      callMode,
      assistantId,
      firstName: String(body.firstName ?? "").trim(),
      phone: phone.e164,
      email: String(body.email ?? "").trim(),
      smsEnabled: Boolean(body.smsEnabled),
      smsTemplate: String(body.smsTemplate ?? ""),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
