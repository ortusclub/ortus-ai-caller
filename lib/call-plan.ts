// The call plan: what happens when someone does not pick up (Sam, 21 Dec 2026).
//
//   voicemail on/off   leave a voicemail
//   text on/off        the follow-up text (the campaign's existing sms_enabled)
//   triesBefore        how many calls are made before that voicemail and/or text (it goes out on this call)
//   triesAfter         how many more calls are made afterwards
//   gapMinutes         the wait between one call to a person and the next
//
// The default is ONE call and NO further calls: nothing is called a second time unless someone changes the plan.
// With the default this behaves exactly as the dialer did before the plan existed.

export type CallPlan = { voicemailEnabled: boolean; triesBefore: number; triesAfter: number; gapMinutes: number };
export const DEFAULT_PLAN: CallPlan = { voicemailEnabled: true, triesBefore: 1, triesAfter: 0, gapMinutes: 1440 };
export const PLAN_LIMITS = { triesBefore: [1, 5], triesAfter: [0, 5], gapMinutes: [30, 10080] } as const;

export type CallPlanInput = { voicemailEnabled?: unknown; triesBefore?: unknown; triesAfter?: unknown; gapMinutes?: unknown };
const given = (v: unknown) => v !== undefined && v !== null;

/** The plan fields a request carries (only those given), `null` when it carries none, or an error. */
export function planInput(body: CallPlanInput | null | undefined): { error: string } | { set: Partial<CallPlan> | null } {
  const b = body ?? {};
  if (![b.voicemailEnabled, b.triesBefore, b.triesAfter, b.gapMinutes].some(given)) return { set: null };
  const set: Partial<CallPlan> = {};
  if (given(b.voicemailEnabled)) {
    if (typeof b.voicemailEnabled !== "boolean") return { error: "voicemailEnabled, when given, must be true or false" };
    set.voicemailEnabled = b.voicemailEnabled;
  }
  for (const key of ["triesBefore", "triesAfter", "gapMinutes"] as const) {
    if (!given(b[key])) continue;
    const n = Number(b[key]);
    const [min, max] = PLAN_LIMITS[key];
    if (!Number.isInteger(n) || n < min || n > max) return { error: `${key}, when given, must be a whole number from ${min} to ${max}` };
    set[key] = n;
  }
  return { set };
}

type PlanRow = { voicemail_enabled?: boolean | null; tries_before?: number | null; tries_after?: number | null; retry_gap_minutes?: number | null };
/** A campaign's plan. A row read before the columns existed gives the default. */
export function planOf(c: PlanRow): CallPlan {
  return {
    voicemailEnabled: c.voicemail_enabled ?? DEFAULT_PLAN.voicemailEnabled,
    triesBefore: c.tries_before ?? DEFAULT_PLAN.triesBefore,
    triesAfter: c.tries_after ?? DEFAULT_PLAN.triesAfter,
    gapMinutes: c.retry_gap_minutes ?? DEFAULT_PLAN.gapMinutes,
  };
}

/** Does this call (the lead's `attempt`-th, counted from 1) leave a voicemail if it reaches one? Once per person. */
export function leavesVoicemail(plan: CallPlan, attempt: number, voicemailsLeft: number): boolean {
  return plan.voicemailEnabled && voicemailsLeft < 1 && attempt >= plan.triesBefore;
}

/** After the lead's `attempt`-th call went unanswered: is the text due now, and is the person called again? */
export function afterUnanswered(plan: CallPlan, attempt: number, alreadyFollowedUp: boolean): { followUp: boolean; callAgain: boolean } {
  return { followUp: !alreadyFollowedUp && attempt >= plan.triesBefore, callAgain: attempt < plan.triesBefore + plan.triesAfter };
}

/** How every voicemail message ends. The status rules use it to recognise a call that ended on the voicemail message. */
export const VOICEMAIL_SIGNOFF = "Thanks, and have a great day.";

/** What is said after the beep when Vapi's voicemail detection hears a voicemail box (wording agreed with Sam, 22 Dec 2026). */
export function voicemailMessage(v: { name: string; host: string; event: string; textFollows: boolean }): string {
  const hi = v.name.trim() ? `Hi ${v.name.trim()}, ` : "Hi, ";
  const who = v.host.trim() ? `this is Alex calling on behalf of ${v.host.trim()} at The Ortus Club` : "this is Alex calling from The Ortus Club";
  const about = v.event.trim() ? ` about ${v.event.trim()}` : "";
  const next = v.textFollows ? "I'll send you a text with the details." : "I'll try you again another time.";
  return `${hi}${who}${about}. ${next} ${VOICEMAIL_SIGNOFF}`;
}
