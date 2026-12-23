import { sql, getCampaign, kvGet, kvSet, type Campaign, type Lead } from "./db";
import { createCall, getCall, spendSince , dropCallVoice } from "./vapi";
import { isWithinCallingWindow, spokenDate, spokenTime, startOfDayIn } from "./time";
import {
  determineStatus,
  extractEmailFromTranscript,
  extractStructured,
  FOLLOWUP_SMS_STATUSES,
  leadQuality,
  renderTemplate,
  twilioReason,
  deliveryStatus,
  SMS_NO_RECEIPT,
} from "./status";
import { smsBlockedCountry } from "./phone";
import { mailerConfigured, sendMail } from "./mail";
import {
  canTextFrom,
  placeMissedCall,
  placeDoubleCallVoicemail,
  callOutcome,
  engageLine,
  ENGAGE_HOLD_MS,
  sendSms,
  SMS_GAP_DAYS,
  textedRecently,
  messageStatus,
  MISSED_CALL_RING_SECONDS,
  TWILIO_DAILY_LIMIT_CODE,
  twilioConfigured,
} from "./twilio";
import { noteSmsSent, smsCapacity } from "./sms-stats";
import { afterUnanswered, leavesVoicemail, planOf, voicemailMessage } from "./call-plan";
import { planColumnsReady } from "./call-plan-store";

export const SMS_WAITING = "⏳ Waiting for SMS capacity";
export const DAILY_BUDGET_USD = Number(process.env.DAILY_BUDGET_USD || 100);
// Inherited from the sheet's MAX_CALLS_PER_CAMPAIGN: a hard stop that makes someone look
// before another 250 AI calls are paid for. Ring-and-drop spends no Vapi money and costs
// about a cent a call, so the cap would only stop a campaign that nothing else needs to
// stop — the SMS window, the calling hours and the blocked-country skip still apply.
export const MAX_CALLS_PER_RUN = Number(process.env.MAX_CALLS_PER_RUN || 250);
export const MAX_CALLS_MISSED_CALL = Number(process.env.MAX_CALLS_MISSED_CALL || 0); // 0 = no cap
// AI calls: two at a time per campaign by default (Sam, 22 Dec 2026). Vapi allows 10 simultaneous calls
// account-wide and the sheet engine shares them; when the account is full the dispatcher waits and retries.
export const AI_CALL_CONCURRENCY = Math.max(1, Number(process.env.AI_CALL_CONCURRENCY || 2));
// Ring-and-drop stays one at a time: Vapi
// isn't involved, but several short calls a second from one number is what carrier
// analytics scores as robocalling, and a flagged number is worth more than a fast
// campaign. Raise MISSED_CALL_CONCURRENCY only with that in mind.
export const MISSED_CALL_CONCURRENCY = Number(process.env.MISSED_CALL_CONCURRENCY || 1);
// How long a lead can sit in "Calling..." before the cron safety-net asks Vapi
// directly (for when the end-of-call webhook was missed). Kept just above the
// call cap (VAPI_MAX_CALL_SECONDS ≈ 4 min) so a genuinely-ended call that lost
// its webhook still reconciles within ~5 min, not 10.
export const STALE_CALL_MINUTES = Number(process.env.STALE_CALL_MINUTES) || 5;
const BUDGET_TZ = "Europe/Rome"; // the sheet engine resets its budget at Rome midnight too

export const DEFAULT_SMS_TEMPLATE =
  "Hi {{prospect_name}} — it's {{caller_name}}. I just tried calling you regarding {{event_name}} in {{event_city}}. " +
  "I was hoping to follow up on the personal invitation we sent you. Please see here for more information on the topic, " +
  "agenda, and other attendees: https://shorturl.at/LKmLT. You can also RSVP via that link. Thanks!";

// ---------------------------------------------------------------------------
// Budget (shared Vapi account → counts the sheet engine's spend as well)
// ---------------------------------------------------------------------------

/** Cached figure only (may be stale, may be null). Never calls Vapi. */
export async function cachedDailySpend(): Promise<{ value: number | null; stale: boolean }> {
  const cached = await kvGet("vapi_spend_today");
  if (!cached) return { value: null, stale: true };
  const [day, amount] = cached.value.split("|");
  if (day !== startOfDayIn(BUDGET_TZ).toISOString()) return { value: null, stale: true };
  return { value: Number(amount), stale: Date.now() - new Date(cached.updated_at).getTime() > 60_000 };
}

export async function dailySpend(): Promise<number> {
  const cached = await cachedDailySpend();
  if (cached.value !== null && !cached.stale) return cached.value;
  const since = startOfDayIn(BUDGET_TZ);
  let amount: number;
  try {
    amount = await spendSince(since);
  } catch {
    // Fall back to this app's own spend if Vapi's list endpoint fails.
    const rows = await sql`select coalesce(sum(cost),0)::float as s from leads where ended_at >= ${since.toISOString()}`;
    amount = Number(rows[0].s);
  }
  await kvSet("vapi_spend_today", `${since.toISOString()}|${amount}`);
  return amount;
}

// ---------------------------------------------------------------------------
// Variables sent to the assistant
// ---------------------------------------------------------------------------

/** Vapi's voicemail detection for this call: the message to leave after the beep, or none (hang up). */
function voicemailFor(c: Campaign, lead: Lead, textFollows: boolean): { message?: string } {
  if (!leaveVm(c, lead)) return {};
  return { message: voicemailMessage({ name: lead.first_name || "", host: c.gd_name || "", event: c.event_name || "", textFollows }) };
}

/** Does the call now being made to this lead leave a voicemail if it reaches one? (The campaign's call plan.) */
function leaveVm(c: Campaign, lead: Lead): boolean {
  const plan = planOf(c);
  // A test call has no attempt count: it is treated as the call on which the voicemail would be left.
  return leavesVoicemail(plan, lead.call_attempt || plan.triesBefore, lead.voicemail_left_count);
}

function variablesFor(c: Campaign, lead: Lead): Record<string, string> {
  const gdFirst = c.gd_name.trim().split(/\s+/)[0] ?? "";
  return {
    prospect_name: lead.first_name,
    prospect_email: lead.email,
    event_name: c.event_name,
    event_date: spokenDate(c.event_date),
    event_city: c.event_city,
    event_area: c.event_city,
    event_venue: c.event_venue,
    event_time: c.event_time ? spokenTime(c.event_time) : "",
    event_timezone: c.event_timezone ?? "",
    event_format: c.event_format,
    event_context: c.event_context,
    target_audience: c.target_audience,
    expected_guests: c.expected_guests,
    client_name: c.client_name,
    caller_name: "Alex",
    host_name: c.gd_name,
    host_first_name: gdFirst,
    host_pronouns: c.gd_pronouns || "They/Them",
    leave_voicemail: leaveVm(c, lead) ? "yes" : "no",
    voicemail_action: leaveVm(c, lead) ? "leave_message" : "hang_up_immediately",
    voicemail_left_count: String(lead.voicemail_left_count),
  };
}

// ---------------------------------------------------------------------------
// Test call: same script and settings as the campaign, sent to one number
// ---------------------------------------------------------------------------

export async function testCall(opts: {
  campaign: Campaign;
  callMode: "ai" | "missed_call";
  assistantId: string;
  firstName: string;
  phone: string;
  email: string;
  smsEnabled: boolean;
  smsTemplate: string;
}): Promise<{ callId: string; sms: string }> {
  const { campaign: c } = opts;
  // A stand-in lead so the assistant hears exactly what a real lead would.
  const lead = {
    first_name: opts.firstName,
    email: opts.email,
    phone: opts.phone,
    voicemail_left_count: 0,
  } as Lead;

  let callId = "";
  if (opts.callMode === "missed_call") {
    callId = await placeMissedCall(opts.phone, c.sms_from_number || undefined);
  } else {
    const call = await createCall({
      assistantId: opts.assistantId,
      phone: opts.phone,
      name: opts.firstName,
      variableValues: variablesFor(c, lead),
      voicemail: voicemailFor(c, lead, opts.smsEnabled && Boolean(opts.smsTemplate.trim())),
      metadata: { campaignId: c.id, test: "true" },
    });
    callId = call.id;
  }

  let sms = "not sent";
  if (opts.smsEnabled && opts.smsTemplate.trim()) {
    const body = renderTemplate(opts.smsTemplate, {
      prospect_name: opts.firstName || "there",
      caller_name: "Alex",
      event_name: c.event_name,
      event_city: c.event_city,
      event_venue: c.event_venue,
      event_date: spokenDate(c.event_date),
      host_name: c.gd_name,
    });
    const from = c.sms_from_number || undefined;
    const blocked = smsBlockedCountry(opts.phone);
    const allowed = canTextFrom(from ?? "", opts.phone);
    if (blocked) sms = `skipped — SMS not supported in ${blocked}`;
    else if (allowed !== true) sms = `skipped — ${allowed}`;
    else if (!twilioConfigured()) sms = "skipped — Twilio not configured";
    else {
      const capacity = await smsCapacity();
      // A test skips the 2-day dedup (it's your own number) but not Twilio's account limit.
      if (!capacity.ok) sms = `skipped — Twilio limit full (${capacity.used}/${capacity.limit})`;
      else {
        await sendSms(opts.phone, body, from);
        await noteSmsSent();
        sms = "sent";
      }
    }
  }
  return { callId, sms };
}

// ---------------------------------------------------------------------------
// Dispatcher: fills free concurrency slots with Queued leads
// ---------------------------------------------------------------------------

async function setNote(id: string, note: string) {
  await sql`update campaigns set status_note = ${note} where id = ${id} and status_note is distinct from ${note}`;
}

async function finishIfDone(id: string) {
  const rows = await sql`
    select count(*) filter (where status = 'Queued')::int as queued,
           count(*) filter (where status = 'Calling...')::int as calling
    from leads where campaign_id = ${id}`;
  const { queued, calling } = rows[0] as { queued: number; calling: number };
  if (queued === 0 && calling === 0) {
    await sql`update campaigns set status = 'completed', status_note = 'All calls finished'
              where id = ${id} and status = 'running'`;
  }
  return { queued, calling };
}

export async function dispatch(campaignId: string): Promise<void> {
  // Short lease so concurrent webhooks / cron ticks don't over-fill the slots.
  const lease = await sql`
    update campaigns set dispatch_lock = now() + interval '45 seconds'
    where id = ${campaignId} and status = 'running'
      and (dispatch_lock is null or dispatch_lock < now())
    returning id`;
  if (!lease.length) return;

  try {
    const planned = await planColumnsReady();
    // Someone waiting for another try is Queued with a time; they are not called before it.
    const due = planned ? sql`and (next_try_at is null or next_try_at <= now())` : sql``;
    const c = await getCampaign(campaignId);
    if (!c || c.status !== "running" || !c.timezone) return;
    if (c.call_mode === "ai" && !c.assistant_id) return;

    if (!isWithinCallingWindow(c.timezone)) {
      await setNote(c.id, `Paused: outside calling hours (${c.timezone.split("/").pop()?.replace(/_/g, " ")})`);
      return;
    }
    const runCap = c.call_mode === "missed_call" ? MAX_CALLS_MISSED_CALL : MAX_CALLS_PER_RUN;
    if (runCap > 0 && c.calls_this_run >= runCap) {
      await setNote(c.id, `Stopped: ${runCap}-call limit per run reached`);
      await sql`update campaigns set status = 'paused' where id = ${c.id}`;
      return;
    }
    const spend = c.call_mode === "missed_call" ? 0 : await dailySpend();
    if (spend >= DAILY_BUDGET_USD) {
      await setNote(c.id, `Paused: daily Vapi budget reached ($${spend.toFixed(2)} / $${DAILY_BUDGET_USD})`);
      return;
    }

    const { queued, calling } = await finishIfDone(c.id);
    if (queued === 0) return;
    const lanes = c.call_mode === "missed_call" ? MISSED_CALL_CONCURRENCY : c.concurrency;
    const slots = runCap > 0 ? Math.min(lanes - calling, runCap - c.calls_this_run) : lanes - calling;
    if (slots <= 0) {
      await setNote(c.id, `Calling (${calling} active, ${queued} queued)`);
      return;
    }

    const claimed = (await sql`
      update leads set status = 'Calling...', status_detail = '', started_at = now(), updated_at = now(),
                       call_attempt = call_attempt + 1
      where id in (
        select id from leads where campaign_id = ${c.id} and status = 'Queued' ${due}
        order by position limit ${slots} for update skip locked)
      returning *`) as Lead[];
    if (!claimed.length && calling === 0 && planned) {
      // Everyone left is waiting for their next try.
      const [w] = (await sql`select min(next_try_at) as at from leads where campaign_id = ${c.id} and status = 'Queued'`) as { at: Date | null }[];
      await setNote(c.id, `Waiting: ${queued} lead${queued === 1 ? "" : "s"} due another try` + (w?.at ? ` from ${new Date(w.at).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""));
      return;
    }

    // Ring-and-drop runs as its own pass: place every call first, wait out the ring once,
    // then finish them. The leads sit in "Calling..." while their phone is actually
    // ringing, instead of flashing past it inside the same statement.
    if (c.call_mode === "missed_call") {
      const placedNow: Lead[] = [];
      for (const lead of claimed) {
        try {
          const textFollows = c.sms_enabled && Boolean(c.sms_template.trim());
          const sid = c.voicemail_drop
            ? await placeDoubleCallVoicemail(
                lead.phone,
                voicemailMessage({ name: lead.first_name || "", host: c.gd_name || "", event: c.event_name || "", textFollows }),
                c.sms_from_number || undefined,
              )
            : await placeMissedCall(lead.phone, c.sms_from_number || undefined);
          await sql`update leads set call_id = ${sid}, status_detail = ${c.voicemail_drop ? "Voicemail drop attempted" : ""},
                      updated_at = now() where id = ${lead.id}`;
          placedNow.push(lead);
        } catch (e) {
          const { text, soft } = twilioReason(e instanceof Error ? e.message : String(e));
          await sql`update leads set status = ${soft ? "Skipped" : "Error"}, status_detail = ${text},
                      ended_at = now(), updated_at = now() where id = ${lead.id}`;
        }
      }
      await sql`update campaigns set calls_this_run = calls_this_run + ${placedNow.length} where id = ${c.id}`;
      if (placedNow.length) {
        await setNote(c.id, `Calling (${placedNow.length} ringing, ${queued - claimed.length} queued)`);
        // A voicemail drop is still being read out when the calls are placed: let it finish before the text.
        await new Promise((r) => setTimeout(r, (c.voicemail_drop ? 32 : MISSED_CALL_RING_SECONDS + 2) * 1000));
        if (c.voicemail_drop) {
          // Say what the message call actually did: connected and for how long, or Twilio's error.
          for (const lead of placedNow) {
            try {
              const sid = ((await sql`select call_id from leads where id = ${lead.id}`)[0] as { call_id: string }).call_id;
              const o = await callOutcome(sid);
              const detail = o.error
                ? `Voicemail drop failed (${o.error})`
                : o.seconds >= 8
                  ? `Voicemail drop: message call connected for ${o.seconds}s`
                  : `Voicemail drop: message call ${o.status}${o.seconds ? `, ${o.seconds}s` : ""} (probably no voicemail left)`;
              await sql`update leads set status_detail = ${detail}, updated_at = now() where id = ${lead.id}`;
            } catch (e) {
              console.error("voicemail drop outcome", lead.id, e);
            }
          }
        }
        for (const lead of placedNow) await finishMissedCall(lead.id);
      }
      await setNote(c.id, `Calling (0 active, ${queued - claimed.length} queued)`);
      await finishIfDone(c.id);
      return;
    }

    let placed = 0;
    let halted = false;
    for (const lead of claimed) {
      try {
        // Drop call in the caller's voice: keep the line busy with a short ring so the AI call lands in
        // voicemail, where it leaves the message. If the ring cannot be placed, the AI call still goes out.
        let release: (() => Promise<void>) | null = null;
        if (c.voicemail_drop) {
          try {
            release = await engageLine(lead.phone, c.sms_from_number || undefined);
          } catch (e) {
            console.error("drop call: could not engage the line", lead.id, e);
          }
        }
        const call = await createCall({
          assistantId: c.assistant_id!,
          phone: lead.phone,
          name: lead.first_name,
          variableValues: variablesFor(c, lead),
          voicemail: voicemailFor(c, lead, c.sms_enabled && Boolean(c.sms_template.trim())),
          voice: c.voicemail_drop ? dropCallVoice() : undefined,
          metadata: { leadId: lead.id, campaignId: c.id, source: "ortus-ai-caller" },
        }).finally(async () => {
          if (!release) return;
          await new Promise((r) => setTimeout(r, ENGAGE_HOLD_MS));
          await release();
        });
        await sql`update leads set call_id = ${call.id}, updated_at = now() where id = ${lead.id}`;
        placed++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const remaining = claimed.slice(claimed.indexOf(lead)).map((l) => l.id);
        if (/concurrency limit/i.test(msg)) {
          // Vapi account is at its simultaneous-call limit (shared with the sheet engine).
          // Temporary: put the leads back and let the next cron tick try again.
          await sql`update leads set status = 'Queued', started_at = null, call_attempt = call_attempt - 1, updated_at = now()
                    where id = any(${remaining}::uuid[]) and call_id is null`;
          const [q] = (await sql`
            select count(*)::int as queued, coalesce(min(position), 0)::int as next_pos
            from leads where campaign_id = ${c.id} and status = 'Queued'`) as { queued: number; next_pos: number }[];
          await setNote(
            c.id,
            `Waiting: too many calls running on the Vapi account — ${q.queued} lead${q.queued === 1 ? "" : "s"} still queued, ` +
              `resuming at #${q.next_pos} — retrying every minute`,
          );
          return;
        }
        if (/not configured|Vapi 40[13]|Vapi 402|Vapi 429|Vapi 5\d\d/.test(msg)) {
          // Account/config problem, not this lead's fault: put the claimed leads back and pause.
          await sql`update leads set status = 'Queued', started_at = null, call_attempt = call_attempt - 1, updated_at = now()
                    where id = any(${remaining}::uuid[]) and call_id is null`;
          await sql`update campaigns set status = 'paused', status_note = ${"Paused — " + msg.slice(0, 300)} where id = ${c.id}`;
          halted = true;
          break;
        }
        await sql`update leads set status = 'Error', status_detail = ${msg.slice(0, 500)}, updated_at = now()
                  where id = ${lead.id}`;
      }
    }
    await sql`update campaigns set calls_this_run = calls_this_run + ${placed} where id = ${c.id}`;
    if (halted) return;
    await setNote(c.id, `Calling (${calling + placed} active, ${queued - claimed.length} queued)`);
    await finishIfDone(c.id);
  } finally {
    await sql`update campaigns set dispatch_lock = null where id = ${campaignId}`;
  }
}

/** The ring is over: record the missed call and send the follow-up text. */
async function finishMissedCall(leadId: string): Promise<void> {
  const done = (await sql`
    update leads set status = 'Missed Call', ended_at = now(), updated_at = now()
    where id = ${leadId} and status = 'Calling...' returning *`) as Lead[];
  if (!done[0]) return;
  await sendFollowupSms(done[0]);
  const after = (await sql`select sms_status from leads where id = ${leadId}`)[0] as { sms_status: string };
  if (after?.sms_status?.startsWith("✅")) {
    await sql`update leads set status = ${"Missed Call - SMS'd"}, updated_at = now() where id = ${leadId}`;
  }
}

// ---------------------------------------------------------------------------
// End-of-call processing (webhook + stale-call reconciliation)
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

export async function processEndOfCall(message: Json): Promise<{ campaignId: string | null }> {
  const call = (message.call ?? {}) as Json;
  const meta = (call.metadata ?? message.metadata ?? {}) as Json;
  const callId = String(call.id ?? message.callId ?? "");
  const leadId = typeof meta.leadId === "string" ? meta.leadId : null;

  const rows = (leadId
    ? await sql`select * from leads where id = ${leadId}`
    : await sql`select * from leads where call_id = ${callId}`) as Lead[];
  const lead = rows[0];
  if (!lead) return { campaignId: null };
  // Idempotent: only the first report for the lead's current call counts.
  if (lead.status !== "Calling..." || (lead.call_id && callId && lead.call_id !== callId)) {
    return { campaignId: lead.campaign_id };
  }

  const artifact = (message.artifact ?? call.artifact ?? {}) as Json;
  const analysis = (message.analysis ?? call.analysis ?? {}) as Json;
  const transcript = String(artifact.transcript ?? message.transcript ?? "");
  let summary = String(analysis.summary ?? message.summary ?? "");
  const endedReason = String(message.endedReason ?? call.endedReason ?? "");
  const startedAt = message.startedAt ?? call.startedAt;
  const endedAt = message.endedAt ?? call.endedAt;
  let durationSec: number | null =
    typeof message.durationSeconds === "number" ? (message.durationSeconds as number) : null;
  if (durationSec === null && startedAt && endedAt) {
    durationSec = Math.round((new Date(String(endedAt)).getTime() - new Date(String(startedAt)).getTime()) / 1000);
  }
  const cost = Number(message.cost ?? call.cost ?? 0) || 0;

  const structured = extractStructured(analysis);
  const status = determineStatus({ structured, endedReason, transcript, summary, durationSec });
  if (structured.callbackRequested && structured.callbackWhen && !/callback requested/i.test(summary)) {
    summary = `Callback requested: ${structured.callbackWhen} | ${summary}`;
  }
  const corrected = structured.correctedEmail || extractEmailFromTranscript(transcript);
  const quality = leadQuality(status, structured, summary + " " + transcript);

  // Whether this call was told to leave a voicemail (the same answer the assistant was given when it was placed).
  const campaign = await getCampaign(lead.campaign_id);
  const leftVoicemail = campaign ? leaveVm(campaign, lead) : lead.voicemail_left_count < 1;

  const updated = (await sql`
    update leads set
      status = ${status},
      ended_at = now(),
      ended_reason = ${endedReason},
      summary = ${summary},
      transcript = ${transcript},
      recording_url = ${String(artifact.recordingUrl ?? "")},
      cost = ${cost},
      lead_quality = ${quality},
      corrected_email = ${corrected && corrected !== lead.email.toLowerCase() ? corrected : ""},
      callback_when = ${structured.callbackWhen},
      voicemail_left_count = voicemail_left_count + ${status === "Voicemail" && leftVoicemail ? 1 : 0},
      updated_at = now()
    where id = ${lead.id} and status = 'Calling...'
    returning *`) as Lead[];

  if (updated[0] && FOLLOWUP_SMS_STATUSES.includes(status)) {
    // The call plan: the text goes after the call it was planned for, once; then the person is called again
    // only if the plan asks for more tries. The default plan never calls anyone twice.
    const planned = campaign ? await planColumnsReady() : false;
    const plan = planOf(campaign ?? {});
    const attempt = Math.max(1, updated[0].call_attempt || 1);
    const next = afterUnanswered(plan, attempt, Boolean((updated[0] as Lead & { followed_up_at?: Date | null }).followed_up_at));
    if (next.followUp || !planned) {
      await sendFollowupSms(updated[0]);
      if (planned) await sql`update leads set followed_up_at = now() where id = ${lead.id}`;
    }
    if (planned && next.callAgain && campaign?.call_mode === "ai") {
      const total = plan.triesBefore + plan.triesAfter;
      await sql`
        update leads set status = 'Queued', call_id = null, started_at = null,
          next_try_at = now() + make_interval(mins => ${plan.gapMinutes}::int),
          status_detail = ${`${status} on try ${attempt} of ${total}; trying again`}, updated_at = now()
        where id = ${lead.id} and status = ${status}`;
    }
  }
  return { campaignId: lead.campaign_id };
}

// ---------------------------------------------------------------------------
// Follow-up SMS
// ---------------------------------------------------------------------------

async function sendFollowupSms(lead: Lead) {
  const c = await getCampaign(lead.campaign_id);
  if (!c || !c.sms_enabled || !c.sms_template.trim()) return;
  const set = (s: string, body = "") =>
    sql`update leads set sms_status = ${s}, sms_body = ${body}, updated_at = now() where id = ${lead.id}`;
  const from = c.sms_from_number || undefined;

  const body = renderTemplate(c.sms_template, {
    prospect_name: lead.first_name || "there",
    caller_name: "Alex",
    event_name: c.event_name,
    event_city: c.event_city,
    event_venue: c.event_venue,
    event_date: spokenDate(c.event_date),
    host_name: c.gd_name,
  });
  if (!twilioConfigured()) return set("❌ SMS not configured", body);
  const blocked = smsBlockedCountry(lead.phone);
  if (blocked) return set(`⏭️ Skipped (SMS not supported in ${blocked})`, body);
  const allowed = canTextFrom(from ?? "", lead.phone);
  if (allowed !== true) return set(`⏭️ Skipped (${allowed})`, body);
  try {
    if (await textedRecently(lead.phone, from)) return set(`🔁 Already texted (${SMS_GAP_DAYS}d)`, body);
    // Twilio's cap is account-wide over a rolling 24h; wait rather than burn the attempt.
    const capacity = await smsCapacity();
    if (!capacity.ok) return set(SMS_WAITING, body);
    const sid = await sendSms(lead.phone, body, from);
    await noteSmsSent();
    await sql`insert into sms_messages (twilio_sid, direction, phone, body, lead_id, from_number)
              values (${sid}, 'outbound', ${lead.phone}, ${body}, ${lead.id}, ${from ?? ""}) on conflict do nothing`;
    await sql`update leads set sms_status = '✅ SMS Sent', sms_body = ${body}, sms_sent_at = now(), updated_at = now()
              where id = ${lead.id}`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // 63038 = account hit Twilio's rolling-24h cap: temporary, so queue it instead of failing.
    if (msg.includes(TWILIO_DAILY_LIMIT_CODE)) return set(SMS_WAITING, body);
    const { text, soft } = twilioReason(msg);
    await set(`${soft ? "⏭️ Skipped" : "❌ Not sent"} (${text})`, body);
  }
}

/**
 * Asks Twilio what became of the follow-up texts it accepted, and says so on the lead: delivered, not
 * delivered (with the reason), or no receipt. Runs from the 1-min cron; looks back three days.
 */
export async function checkSmsDelivery(limit = 40): Promise<number> {
  if (!twilioConfigured()) return 0;
  const rows = (await sql`
    select l.id, l.sms_sent_at,
           (select m.twilio_sid from sms_messages m
             where m.lead_id = l.id and m.direction = 'outbound' and m.twilio_sid <> ''
             order by m.created_at desc limit 1) as sid
    from leads l
    where l.sms_status in ('✅ SMS Sent', '✅ SMS Sent (queued)')
      and l.sms_sent_at < now() - interval '40 seconds' and l.sms_sent_at > now() - interval '3 days'
    order by l.sms_sent_at limit ${limit}`) as { id: string; sms_sent_at: string; sid: string | null }[];
  let settled = 0;
  for (const r of rows) {
    const age = (Date.now() - new Date(r.sms_sent_at).getTime()) / 60_000;
    let next: string | null;
    try {
      if (!r.sid) next = age >= 30 ? SMS_NO_RECEIPT : null;
      else {
        const m = await messageStatus(r.sid);
        next = deliveryStatus(m.status, m.error_code, age);
      }
    } catch (e) {
      console.error("sms delivery check", r.id, e);
      continue;
    }
    if (!next) continue;
    await sql`update leads set sms_status = ${next}, updated_at = now() where id = ${r.id}`;
    settled++;
  }
  return settled;
}

/**
 * Re-sends the texts that were waiting for capacity. Runs from the 1-min cron.
 * Oldest first, and it stops as soon as Twilio's window is full again.
 */
export async function retryWaitingSms(limit = 25): Promise<number> {
  if (!twilioConfigured()) return 0;
  const waiting = (await sql`
    select l.* from leads l join campaigns c on c.id = l.campaign_id
    where l.sms_status = ${SMS_WAITING} and c.sms_enabled
    order by l.updated_at limit ${limit}`) as Lead[];
  let sent = 0;
  for (const lead of waiting) {
    const capacity = await smsCapacity();
    if (!capacity.ok) break;
    const body = lead.sms_body;
    if (!body) {
      await sql`update leads set sms_status = '', updated_at = now() where id = ${lead.id}`;
      continue;
    }
    try {
      const campaignFrom = (await sql`select sms_from_number from campaigns where id = ${lead.campaign_id}`)[0] as
        | { sms_from_number: string }
        | undefined;
      const retryFrom = campaignFrom?.sms_from_number || undefined;
      if (await textedRecently(lead.phone, retryFrom)) {
        await sql`update leads set sms_status = ${`🔁 Already texted (${SMS_GAP_DAYS}d)`}, updated_at = now() where id = ${lead.id}`;
        continue;
      }
      const sid = await sendSms(lead.phone, body, retryFrom);
      await noteSmsSent();
      await sql`insert into sms_messages (twilio_sid, direction, phone, body, lead_id, from_number)
                values (${sid}, 'outbound', ${lead.phone}, ${body}, ${lead.id}, ${retryFrom ?? ""}) on conflict do nothing`;
      await sql`update leads set sms_status = '✅ SMS Sent (queued)', sms_sent_at = now(), updated_at = now()
                where id = ${lead.id}`;
      sent++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes(TWILIO_DAILY_LIMIT_CODE)) break; // still full; leave the rest queued
      const { text, soft } = twilioReason(msg);
      await sql`update leads set sms_status = ${`${soft ? "⏭️ Skipped" : "❌ Not sent"} (${text})`}, updated_at = now()
                where id = ${lead.id}`;
    }
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Stale calls: webhook never arrived → ask Vapi directly
// ---------------------------------------------------------------------------

export async function reconcileStaleCalls(): Promise<number> {
  const stale = (await sql`
    select * from leads where status = 'Calling...'
      and started_at < now() - make_interval(mins => ${STALE_CALL_MINUTES})
    limit 20`) as Lead[];
  let fixed = 0;
  for (const lead of stale) {
    if (!lead.call_id) {
      await sql`update leads set status = 'Error', status_detail = 'Call was never created', updated_at = now()
                where id = ${lead.id} and status = 'Calling...'`;
      fixed++;
      continue;
    }
    // Twilio call SIDs start with "CA": a ring-drop whose invocation died during the
    // wait. There's nothing to ask Vapi about — just finish it.
    if (lead.call_id.startsWith("CA")) {
      await finishMissedCall(lead.id);
      fixed++;
      continue;
    }
    try {
      const call = await getCall(lead.call_id);
      if (call?.status === "ended") {
        await processEndOfCall({ ...call, call, metadata: { leadId: lead.id } });
        fixed++;
      } else if (Date.now() - new Date(lead.started_at!).getTime() > 30 * 60_000) {
        await sql`update leads set status = 'Error', status_detail = 'Auto-cleared (no result after 30 min)', updated_at = now()
                  where id = ${lead.id} and status = 'Calling...'`;
        fixed++;
      }
    } catch (e) {
      console.error("reconcile", lead.id, e);
    }
  }
  return fixed;
}

// ---------------------------------------------------------------------------
// Reply notification to the GD
// ---------------------------------------------------------------------------

async function notifyReply(leadId: string, phone: string, message: string) {
  if (!mailerConfigured()) return;
  const rows = (await sql`
    select l.first_name, l.email as lead_email, l.status, l.position,
           c.id as campaign_id, c.name, c.event_name, c.gd_name, c.gd_email
    from leads l join campaigns c on c.id = l.campaign_id where l.id = ${leadId}`) as {
    first_name: string;
    lead_email: string;
    status: string;
    position: number;
    campaign_id: string;
    name: string;
    event_name: string;
    gd_name: string;
    gd_email: string;
  }[];
  const r = rows[0];
  if (!r?.gd_email) return;
  const link = `${(process.env.APP_URL || "").replace(/\/$/, "")}/campaigns/${r.campaign_id}`;
  const who = r.first_name || phone;
  const lines = [
    `${who} replied to the follow-up text for ${r.event_name}.`,
    "",
    `"${message}"`,
    "",
    `From:      ${phone}`,
    r.lead_email ? `Email:     ${r.lead_email}` : "",
    `Call:      ${r.status}`,
    `Campaign:  ${r.name} (lead #${r.position})`,
    "",
    link ? `Open the campaign: ${link}` : "",
    "",
    "Replies come back to +1 224 231 6740, not to this email.",
  ]
    .filter((l) => l !== "")
    .join("\n");
  await sendMail({
    to: r.gd_email,
    subject: `Reply from ${who} — ${r.event_name}`,
    body: lines,
  });
}

// ---------------------------------------------------------------------------
// Inbound SMS replies (polled from Twilio; the number's webhook still points at the sheet)
// ---------------------------------------------------------------------------

export async function pollInboundReplies(): Promise<number> {
  if (!twilioConfigured()) return 0;
  const last = await kvGet("inbound_poll_since");
  const since = last ? new Date(last.value) : new Date(Date.now() - 60 * 60_000);
  const { inboundSince } = await import("./twilio");
  const msgs = await inboundSince(since);
  let newest = since;
  let stored = 0;
  for (const m of msgs) {
    const at = new Date(m.date_sent ?? m.date_created);
    if (at > newest) newest = at;
    const lead = (await sql`select id from leads where phone = ${m.from} order by updated_at desc limit 1`)[0] as
      | { id: string }
      | undefined;
    // from_number on an inbound row is the number of ours they replied to.
    const ins = await sql`insert into sms_messages (twilio_sid, direction, phone, body, lead_id, from_number, created_at)
                          values (${m.sid}, 'inbound', ${m.from}, ${m.body}, ${lead?.id ?? null}, ${m.to ?? ""},
                                  ${at.toISOString()})
                          on conflict (twilio_sid) do nothing returning id`;
    if (ins.length && lead) {
      await sql`update leads set last_reply = ${m.body}, last_reply_at = ${at.toISOString()}, updated_at = now()
                where phone = ${m.from}`;
      stored++;
      await notifyReply(lead.id, m.from, m.body);
    }
  }
  await kvSet("inbound_poll_since", newest.toISOString());
  return stored;
}
