// Call-outcome classification, ported from the Apps Script engine (determineStatus_,
// detectAiGatekeeper_, detectNumberFailed_, extractStructured_) plus Vapi's endedReason.

export const RETRYABLE_STATUSES = ["Voicemail", "No Answer"];
export const FOLLOWUP_SMS_STATUSES = ["Voicemail", "No Answer"];

export type Structured = {
  callStatus: string;
  callbackRequested: boolean;
  callbackWhen: string;
  success: boolean | null;
  outcome: string;
  correctedEmail: string;
};

type Json = Record<string, unknown>;

export function extractStructured(analysis: Json | undefined | null): Structured {
  const out: Structured = {
    callStatus: "",
    callbackRequested: false,
    callbackWhen: "",
    success: null,
    outcome: "",
    correctedEmail: "",
  };
  if (!analysis) return out;
  const candidates = [
    analysis.structuredData,
    analysis.structured_data,
    analysis.json,
    analysis.extraction,
    analysis.output,
  ];
  let data: Json | null = null;
  for (const c of candidates) {
    if (typeof c === "string") {
      try {
        const parsed = JSON.parse(c);
        if (parsed && typeof parsed === "object") {
          data = parsed;
          break;
        }
      } catch {}
    } else if (c && typeof c === "object") {
      data = c as Json;
      break;
    }
  }
  const successEval = analysis.successEvaluation;
  if (!data) data = {};
  const pick = (...keys: string[]) => keys.map((k) => data![k]).find((v) => v !== undefined);

  const cs = pick("call_status", "callStatus", "call status", "status");
  if (typeof cs === "string") out.callStatus = cs.trim();
  const cr = pick("callback_requested", "callbackRequested", "callback requested");
  out.callbackRequested = cr === true || (typeof cr === "string" && cr.trim().toLowerCase() === "true");
  const cw = pick("callback_when", "callbackWhen", "callback when");
  if (typeof cw === "string") out.callbackWhen = cw.trim();
  const sf = pick("success", "Success", "successEvaluation", "result", "passed") ?? successEval;
  if (typeof sf === "boolean") out.success = sf;
  else if (typeof sf === "string") {
    const v = sf.trim().toLowerCase();
    if (["true", "yes", "pass", "good"].includes(v)) out.success = true;
    if (["false", "no", "fail", "bad"].includes(v)) out.success = false;
  }
  const oc = pick("outcome", "Outcome");
  if (typeof oc === "string") out.outcome = oc.trim();
  const ce = pick("corrected_email", "correctedEmail", "new_email", "updated_email", "email_correction");
  if (typeof ce === "string" && ce.includes("@")) out.correctedEmail = ce.trim().toLowerCase();
  return out;
}

function normalizeStatus(s: string): string {
  const v = s.trim().toLowerCase();
  if (!v) return "";
  if (v.includes("ai gatekeeper")) return "AI Gatekeeper";
  if (v.includes("spoke")) return "Spoke to Human";
  if (v.includes("voicemail")) return "Voicemail";
  if (/number failed|invalid|not in service|disconnected/.test(v)) return "Number Failed";
  if (v.includes("no answer") || v.includes("no_answer")) return "No Answer";
  if (v.includes("hung up") || v.includes("hangup") || v.includes("≤30")) return "Hung Up (≤30s)";
  return "";
}

export function detectAiGatekeeper(transcript: string) {
  const t = transcript
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9\s']/g, " ")
    .replace(/\s+/g, " ");
  const greeting = ["record your name", "reason for calling", "see if this person is available"];
  const rejection = [
    "this person is not available",
    "leave an additional message",
    "please reply after the tone",
    "not available right now",
    "cannot take your call",
    "is not available if you would like",
  ];
  return {
    detected: greeting.every((g) => t.includes(g)),
    rejected: rejection.some((r) => t.includes(r)),
  };
}

export function detectNumberFailed(transcript: string, summary: string): boolean {
  const text = (summary + " " + transcript).toLowerCase();
  return [
    "number is not in service",
    "not in service",
    "invalid number",
    "could not be completed",
    "failed to connect",
    "connection failed",
    "unallocated number",
    "disconnected",
    "no route to destination",
  ].some((p) => text.includes(p));
}

// How every voicemail message ends (the same text as VOICEMAIL_SIGNOFF in call-plan.ts; a test keeps them equal).
export const VOICEMAIL_SIGNOFF = "Thanks, and have a great day.";

/** True when the transcript has words but every line is Alex's ("AI: ..."): the other side never said anything. */
export function nobodySpoke(transcript: string): boolean {
  const lines = transcript.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.length > 0 && lines.every((l) => /^(ai|assistant|bot)\s*:/i.test(l));
}

export function determineStatus(input: {
  structured: Structured;
  endedReason: string;
  transcript: string;
  summary: string;
  durationSec: number | null;
}): string {
  const fromVapi = normalizeStatus(input.structured.callStatus);
  // Only Alex spoke: nobody was reached, whatever the call analysis says (22 Dec 2026: a voicemail box that took
  // Alex's greeting was filed as "Spoke to Human", so the follow-up text never went). A line that stayed open and
  // silent until the call timed out is a voicemail box; anything else is no answer.
  if (nobodySpoke(input.transcript) && (!fromVapi || fromVapi === "Spoke to Human" || fromVapi === "Hung Up (≤30s)")) {
    // Ended on silence or on a detected voicemail, or Alex got as far as the voicemail message: a voicemail box.
    // ...or Alex ended the call itself: with nobody speaking, that only happens after the voicemail fallback has
    // said its message (22 Dec 2026: the transcript cut the last word, so the sign-off alone is not a safe test).
    return /silence|voicemail|assistant-ended/i.test(input.endedReason) || input.transcript.includes(VOICEMAIL_SIGNOFF) ? "Voicemail" : "No Answer";
  }
  if (fromVapi) return fromVapi;

  const reason = input.endedReason.toLowerCase();
  const t = input.transcript.trim();
  const tl = t.toLowerCase();
  const sl = input.summary.toLowerCase();

  if (reason === "voicemail") return "Voicemail";
  if (reason === "customer-did-not-answer" || reason === "customer-busy") return "No Answer";
  if (!t && (reason.includes("failed") || reason.includes("error") || reason.includes("invalid")))
    return "Number Failed";

  const gk = detectAiGatekeeper(t);
  if (gk.detected && gk.rejected) return "AI Gatekeeper";
  if (detectNumberFailed(t, input.summary)) return "Number Failed";

  const hasVoicemail = ["voicemail", "leave a message", "after the beep", "after the tone", "not available"].some(
    (p) => tl.includes(p) || sl.includes(p),
  );
  if (hasVoicemail) return "Voicemail";

  const automated = ["please leave", "after the", "beep", "tone", "not available", "voicemail", "message", "record your"];
  const onlyAutomated = automated.some((p) => tl.includes(p));

  if (input.durationSec !== null && input.durationSec <= 30 && t.length > 0) {
    if (t.length < 100 || onlyAutomated) return "No Answer";
    return "Hung Up (≤30s)";
  }
  if (!t) return "No Answer";
  if (t.length < 100 || onlyAutomated) return "No Answer";
  return "Spoke to Human";
}

/**
 * GOOD / BAD only for calls that reached someone. Differs from the sheet on purpose:
 * the sheet marked every Voicemail/No Answer as GOOD and matched words like "yes"/"okay"
 * anywhere in the transcript, which made the column meaningless.
 */
export function leadQuality(status: string, s: Structured, text: string): string {
  if (status !== "Spoke to Human") return status === "Number Failed" ? "BAD" : "";
  if (s.success === true) return "GOOD";
  if (s.success === false) return "BAD";
  const lower = text.toLowerCase();
  const declines = [
    "not interested", "no thanks", "no thank you", "don't call", "stop calling", "remove me",
    "take me off", "not for me", "leave me alone", "don't contact",
  ];
  if (declines.some((p) => lower.includes(p))) return "BAD";
  if (s.callbackRequested) return "GOOD";
  const interest = [
    "i'll attend", "i will attend", "count me in", "sign me up", "sounds good", "sounds great",
    "tell me more", "send it", "resend", "i'll look", "i will look", "i'll check", "i'd love",
    "i would love", "interested",
  ];
  return interest.some((p) => lower.includes(p)) ? "GOOD" : "BAD";
}

function normalizeSpokenEmail(spoken: string): string {
  const email = spoken
    .toLowerCase()
    .trim()
    .replace(/\s+at\s+/g, "@")
    .replace(/\s+dot\s+/g, ".")
    .replace(/\s+dash\s+/g, "-")
    .replace(/\s+underscore\s+/g, "_")
    .replace(/\s+/g, "");
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) ? email : "";
}

export function extractEmailFromTranscript(transcript: string): string {
  const t = transcript.toLowerCase();
  const patterns = [
    /(?:it'?s|my email is|email is|address is|send (?:it |the )?(?:details |invite |invitation )?to)\s+([a-z0-9][a-z0-9._%+-]*\s*(?:at|@)\s*[a-z0-9][a-z0-9.-]*\s*(?:dot|\.)\s*[a-z]{2,})/g,
  ];
  for (const p of patterns) {
    for (const m of t.matchAll(p)) {
      const e = normalizeSpokenEmail(m[1]);
      if (e) return e;
    }
  }
  return "";
}

export function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, k) => vars[k.toLowerCase()] ?? "");
}

/**
 * Vapi only writes a summary when the assistant's summaryPlan is enabled, and it can lag
 * or be skipped. When there's none, describe the call from its end reason so the Outcome
 * column isn't just blank.
 */
const ENDED_REASON_TEXT: Record<string, string> = {
  voicemail: "Reached voicemail",
  "customer-did-not-answer": "No answer",
  "customer-busy": "Line busy",
  "customer-ended-call": "They ended the call",
  "assistant-ended-call": "Alex ended the call",
  "assistant-said-end-call-phrase": "Alex ended the call",
  "assistant-forwarded-call": "Call was forwarded",
  "silence-timed-out": "Answered, but nobody spoke",
  "exceeded-max-duration": "Hit the call length limit",
  "pipeline-error": "Call failed (Vapi error)",
};

export function outcomeFallback(endedReason: string, transcript: string): string {
  const base =
    ENDED_REASON_TEXT[endedReason] ??
    (/fail|error|invalid|rejected/i.test(endedReason) ? "Call could not be completed" : "");
  if (!base) return endedReason ? endedReason.replace(/-/g, " ") : "";
  return transcript.trim() ? `${base} · transcript below` : base;
}

// ---------------------------------------------------------------------------
// Twilio errors in plain words
// ---------------------------------------------------------------------------

/**
 * Most of what Twilio rejects isn't a fault — it's a number we were never going to
 * reach: a landline, a country the account isn't cleared for, a route that doesn't
 * exist. "Twilio 400 (21635: 'To' number cannot be a landline)" tells a GD nothing
 * they can act on, and dressed in red it reads like the app broke.
 *
 * `soft` marks the ones that are a fact about the number rather than a failure.
 */
const TWILIO_REASONS: Record<string, { text: string; soft: boolean }> = {
  "21216": { text: "Calls to this country aren't enabled on our Twilio account", soft: true },
  "21612": { text: "Our number can't text this country", soft: true },
  "21614": { text: "Landline — can't receive texts", soft: true },
  "21635": { text: "Landline — can't receive texts", soft: true },
  "21211": { text: "Not a valid phone number", soft: true },
  "21217": { text: "Not a valid phone number", soft: true },
  "21408": { text: "Texts to this country aren't enabled on our Twilio account", soft: true },
  "21606": { text: "Our number can't text this number", soft: true },
  "30003": { text: "Phone is switched off or unreachable", soft: true },
  "30005": { text: "Number doesn't exist any more", soft: true },
  "30006": { text: "Landline or unreachable carrier", soft: true },
  "30007": { text: "Carrier blocked the message as spam", soft: false },
  "30004": { text: "The phone or its network blocked the message", soft: false },
  "30008": { text: "The phone network did not deliver it (no reason given)", soft: false },
  "30034": { text: "US number not registered for texting (A2P 10DLC)", soft: false },
  "30410": { text: "Phone network timed out", soft: false },
  "63038": { text: "Daily text limit reached — waiting for capacity", soft: true },
};

export type TwilioReason = { text: string; soft: boolean };

export function twilioReason(raw: string): TwilioReason {
  const code = raw.match(/\((\d{4,5}):/)?.[1];
  const known = code ? TWILIO_REASONS[code] : undefined;
  if (known) return known;
  // Unknown code: keep Twilio's own sentence, without the HTTP wrapper and account id.
  const inner = raw.match(/\(\d+:\s*([^)]+)\)/)?.[1] ?? raw;
  return { text: inner.replace(/Account AC[0-9a-f]+ /i, "").slice(0, 160), soft: false };
}

/**
 * What to show once Twilio reports back on a text it accepted. "SMS Sent" only ever meant Twilio took it;
 * the phone network can still drop it (Sam's Italian phone, 23 Dec 2026). null = no news yet, ask again later.
 */
export const SMS_DELIVERED = "✅ SMS Delivered";
export const SMS_NO_RECEIPT = "✅ SMS Sent (no delivery receipt)";
export function deliveryStatus(twilioStatus: string, errorCode: number | string | null, ageMinutes: number): string | null {
  const st = (twilioStatus || "").toLowerCase();
  if (st === "delivered") return SMS_DELIVERED;
  if (st === "undelivered" || st === "failed") {
    const code = String(errorCode ?? "");
    const reason = TWILIO_REASONS[code]?.text ?? (code ? `Twilio error ${code}` : "no reason given");
    return `❌ Not delivered (${reason})`;
  }
  // Some networks never send a receipt: stop asking after half an hour, and say so.
  return ageMinutes >= 30 ? SMS_NO_RECEIPT : null;
}
