// Start settings a DRAFT can carry, so whoever starts it later sees what it was prepared with instead of the
// form's defaults: the calling timezone, AI call or missed call, and whether a text follows an unanswered call.
// All optional. Nothing here starts anything; the start action still writes its own values when calling begins.

export type DraftLaunchInput = {
  callMode?: unknown;
  timezone?: unknown;
  smsEnabled?: unknown;
  smsTemplate?: unknown;
  smsFromNumber?: unknown;
};

export type DraftLaunch = {
  callMode: "ai" | "missed_call" | null;
  timezone: string | null;
  smsEnabled: boolean | null;
  smsTemplate: string | null;
  smsFromNumber: string | null;
};

const given = (v: unknown) => v !== undefined && v !== null;

function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The settings to store (null = leave that one as it is), `null` when the body gives none, or an error. */
export function draftLaunch(body: DraftLaunchInput | null | undefined): { error: string } | { set: DraftLaunch | null } {
  const b = body ?? {};
  if (![b.callMode, b.timezone, b.smsEnabled, b.smsTemplate, b.smsFromNumber].some(given)) return { set: null };
  const set: DraftLaunch = { callMode: null, timezone: null, smsEnabled: null, smsTemplate: null, smsFromNumber: null };
  if (given(b.callMode)) {
    if (b.callMode !== "ai" && b.callMode !== "missed_call") return { error: "Call mode, when given, must be ai or missed_call" };
    set.callMode = b.callMode;
  }
  if (given(b.timezone)) {
    const zone = String(b.timezone).trim();
    if (!zone || zone.length > 64 || !validZone(zone)) return { error: "Calling timezone, when given, must be a timezone name like Europe/London" };
    set.timezone = zone;
  }
  if (given(b.smsEnabled)) {
    if (typeof b.smsEnabled !== "boolean") return { error: "smsEnabled, when given, must be true or false" };
    set.smsEnabled = b.smsEnabled;
  }
  if (given(b.smsTemplate)) set.smsTemplate = String(b.smsTemplate).slice(0, 1000);
  if (given(b.smsFromNumber)) set.smsFromNumber = String(b.smsFromNumber).trim().slice(0, 32);
  return { set };
}
