const VAPI = "https://api.vapi.ai";

function key(): string {
  const k = process.env.VAPI_API_KEY;
  if (!k) throw new Error("VAPI_API_KEY is not configured");
  return k;
}

async function vapiFetch(path: string, init: RequestInit = {}) {
  const res = await fetch(VAPI + path, {
    ...init,
    headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Vapi ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

// The number every AI call is placed FROM (VAPI_PHONE_NUMBER_ID). There's only
// one, so operators can't choose it; the dialer screen shows it. Cached 10 min.
let callingNumberCache: { value: string; at: number } | null = null;
export async function callingNumber(): Promise<string> {
  const id = process.env.VAPI_PHONE_NUMBER_ID;
  if (!id) return "";
  if (callingNumberCache && Date.now() - callingNumberCache.at < 600_000) return callingNumberCache.value;
  const p = await vapiFetch(`/phone-number/${encodeURIComponent(id)}`);
  const value = String((p && (p.number || p.sipUri)) || "");
  callingNumberCache = { value, at: Date.now() };
  return value;
}

export type VapiAssistant = { id: string; name: string };

export async function listAssistants(): Promise<VapiAssistant[]> {
  const data = await vapiFetch("/assistant?limit=100");
  const arr: { id: string; name?: string }[] = Array.isArray(data) ? data : data?.data ?? [];
  return arr.map((a) => ({ id: a.id, name: a.name || a.id })).sort((a, b) => a.name.localeCompare(b.name));
}

export function webhookUrl(): string {
  const base = (process.env.APP_URL || "").replace(/\/$/, "");
  if (!base) throw new Error("APP_URL is not configured");
  return `${base}/api/vapi/webhook?token=${encodeURIComponent(process.env.VAPI_WEBHOOK_SECRET || "")}`;
}

export async function createCall(params: {
  assistantId: string;
  phone: string;
  name: string;
  variableValues: Record<string, string>;
  metadata: Record<string, string | number>;
  /** Vapi's own voicemail detection for this call: `message` is said after the beep; without one the call hangs up. */
  voicemail?: { message?: string };
  /** A voice for this call only, e.g. { provider: "11labs", voiceId: "…" }. Left as the assistant's when absent. */
  voice?: Record<string, unknown>;
}): Promise<{ id: string }> {
  const phoneNumberId = process.env.VAPI_PHONE_NUMBER_ID;
  if (!phoneNumberId) throw new Error("VAPI_PHONE_NUMBER_ID is not configured");
  // VAPI_VOICEMAIL_DETECTION=0 switches detection off without a release.
  const detect = params.voicemail && process.env.VAPI_VOICEMAIL_DETECTION !== "0";
  try {
    const voice = params.voice ? { voice: params.voice } : {};
    return await placeCall(params, phoneNumberId, { ...(detect ? voicemailOverrides(params.voicemail!.message) : {}), ...voice });
  } catch (e) {
    // If Vapi refuses the voicemail settings themselves, the call still goes out the way it did before.
    if (detect && /voicemail|hook/i.test(e instanceof Error ? e.message : String(e))) {
      console.error("[vapi] voicemail detection refused, calling without it:", e instanceof Error ? e.message : e);
      return placeCall(params, phoneNumberId, {});
    }
    throw e;
  }
}

export function voicemailOverrides(message?: string): Record<string, unknown> {
  return {
    voicemailDetection: {
      provider: "vapi",
      backoffPlan: { startAtSeconds: 2, frequencySeconds: 2.5, maxRetries: 6 },
      // How long Vapi waits for a beep before speaking the message. Many boxes record straight away with no
      // beep (Sam's phone, 22 Dec 2026): a long wait there is dead air until the call times out. Tunable.
      beepMaxAwaitSeconds: Math.min(60, Math.max(0, Number(process.env.VAPI_BEEP_WAIT_SECONDS ?? 4))),
    },
    ...(message ? { voicemailMessage: message } : {}),
    // The fallback for a voicemail box the detector does not recognise (Sam's phone, 22 Dec 2026): when nobody
    // says anything for a few seconds after Alex speaks, Alex says the voicemail message and ends the call,
    // instead of asking "Are you still there?". It fires once per call. Hooks in an override are added to the
    // assistant's own; this one is shorter than the assistant's idle message, so it speaks first.
    ...(message
      ? {
          hooks: [
            {
              on: "customer.speech.timeout",
              name: "voicemail_fallback",
              options: { timeoutSeconds: VOICEMAIL_FALLBACK_SECONDS, triggerMaxCount: 1, triggerResetMode: "never" },
              do: [{ type: "say", exact: message }, { type: "tool", tool: { type: "endCall" } }],
            },
          ],
        }
      : {}),
  };
}

// Seconds of silence after Alex speaks before the voicemail message is said. Tunable without a release.
export const VOICEMAIL_FALLBACK_SECONDS = Math.min(30, Math.max(2, Number(process.env.VAPI_VOICEMAIL_FALLBACK_SECONDS) || 5));

function placeCall(
  params: { assistantId: string; phone: string; name: string; variableValues: Record<string, string>; metadata: Record<string, string | number> },
  phoneNumberId: string,
  extra: Record<string, unknown>,
): Promise<{ id: string }> {
  return vapiFetch("/call", {
    method: "POST",
    body: JSON.stringify({
      assistantId: params.assistantId,
      phoneNumberId,
      customer: { number: params.phone, name: params.name || undefined },
      metadata: params.metadata,
      assistantOverrides: {
        variableValues: params.variableValues,
        // Cap the call so a no-answer that connects to voicemail / ringback / dead
        // air can't drift to Vapi's ~10-min default — it ends here and the next
        // lead dials. Tunable via VAPI_MAX_CALL_SECONDS. A real outreach call
        // (confirm identity + follow up on the invite) is well under this.
        maxDurationSeconds: Number(process.env.VAPI_MAX_CALL_SECONDS) || 240,
        // Send this call's end-of-call report to THIS app, not to the assistant's default
        // server URL (the Apps Script sheet engine).
        server: {
          url: webhookUrl(),
          headers: { "x-webhook-secret": process.env.VAPI_WEBHOOK_SECRET || "" },
        },
        serverMessages: ["end-of-call-report"],
        ...extra,
      },
    }),
  });
}

export async function getCall(id: string) {
  return vapiFetch(`/call/${encodeURIComponent(id)}`);
}

/** Total Vapi spend since `since` across the whole account (this app + the sheet engine). */
export async function spendSince(since: Date): Promise<number> {
  const data = await vapiFetch(`/call?limit=1000&createdAtGe=${encodeURIComponent(since.toISOString())}`);
  const arr: { cost?: number }[] = Array.isArray(data) ? data : data?.data ?? data?.results ?? [];
  return arr.reduce((sum, c) => sum + (Number(c.cost) || 0), 0);
}

/** Resolves Vapi's authenticated recording endpoint to a short-lived signed URL. */
export async function recordingRedirect(callId: string, type = "mono"): Promise<string | null> {
  const suffix =
    { mono: "mono-recording", stereo: "stereo-recording", customer: "customer-recording", assistant: "assistant-recording" }[
      type
    ] ?? "mono-recording";
  const res = await fetch(`${VAPI}/call/${encodeURIComponent(callId)}/${suffix}`, {
    headers: { Authorization: `Bearer ${key()}` },
    redirect: "manual",
    cache: "no-store",
  });
  return res.headers.get("location");
}

// The voice Alex uses on a drop call: ElevenLabs "Daniel", a British male voice, through Vapi's own ElevenLabs
// access (Sam, 23 Dec 2026: "a British accent"). DROP_CALL_VOICE_ID picks another ElevenLabs voice;
// DROP_CALL_VOICE_ID=assistant keeps the assistant's usual voice.
export function dropCallVoice(): Record<string, unknown> | undefined {
  const id = process.env.DROP_CALL_VOICE_ID || "onwK4e9ZLuTAKqWW03F9";
  return id === "assistant" ? undefined : { provider: "11labs", voiceId: id };
}
