// Shared by the CSV preview (browser) and the API (server).

export type PhoneCheck =
  | { ok: true; e164: string; warning?: string }
  | { ok: false; error: string };

// From the "Overview" tab of the Simple Automated Calling sheet: countries where the
// +1 Twilio number's follow-up SMS does not arrive (or can't be replied to).
const SMS_BLOCKED: Record<string, string> = {
  "852": "Hong Kong",
  "62": "Indonesia",
  "60": "Malaysia",
  "64": "New Zealand",
  "63": "Philippines",
  "66": "Thailand",
  "33": "France",
};
const SMS_NO_REPLY: Record<string, string> = {
  "39": "Italy",
  "32": "Belgium",
  "65": "Singapore",
};

function prefixMatch(digits: string, table: Record<string, string>): string | null {
  for (const len of [3, 2, 1]) {
    const hit = table[digits.slice(0, len)];
    if (hit) return hit;
  }
  return null;
}

/**
 * Numbers must include the country code. "+44 7700 900123", "447700900123" and
 * "0044 7700 900123" are all accepted; "07700 900123" (no country code) is rejected
 * instead of being silently dialled as a wrong international number.
 */
export function checkPhone(raw: unknown): PhoneCheck {
  let s = String(raw ?? "").trim();
  if (!s) return { ok: false, error: "Missing phone" };
  // Excel sometimes turns long numbers into 4.47700900123E+11
  if (/^\d+(\.\d+)?e\+\d+$/i.test(s)) s = Number(s).toFixed(0);
  s = s.replace(/[^\d+]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  const hasPlus = s.startsWith("+");
  const digits = s.replace(/\D/g, "");
  if (!hasPlus && digits.startsWith("0")) {
    return { ok: false, error: "Missing country code (starts with 0)" };
  }
  if (digits.length < 8 || digits.length > 15) {
    return { ok: false, error: `Invalid length (${digits.length} digits)` };
  }
  const e164 = "+" + digits;
  const blocked = prefixMatch(digits, SMS_BLOCKED);
  if (blocked) return { ok: true, e164, warning: `${blocked}: can't receive the follow-up SMS` };
  const noReply = prefixMatch(digits, SMS_NO_REPLY);
  if (noReply) return { ok: true, e164, warning: `${noReply}: SMS arrives but can't be replied to` };
  return { ok: true, e164 };
}

/** Country name if the Twilio number can't text this E.164 number (Overview tab, red rows). */
export function smsBlockedCountry(e164: string): string | null {
  return prefixMatch(e164.replace(/\D/g, ""), SMS_BLOCKED);
}

// Enrichment placeholders, not real inboxes (LinkedIn / Apollo). Blank them instead of
// passing them to Alex or writing them to the export.
const PLACEHOLDER_EMAIL_DOMAINS = ["linkedmembership.id", "apollo.id"];

export function cleanEmail(raw: unknown): { email: string; removed?: string } {
  const email = String(raw ?? "").trim();
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (PLACEHOLDER_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith("." + d))) {
    return { email: "", removed: `@${domain}` };
  }
  return { email };
}
