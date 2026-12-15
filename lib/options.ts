// Choices shared by the new-campaign form and the API.
export const PRONOUNS = ["He/Him", "She/Her", "They/Them"];

/**
 * GD pronouns are optional: the calling script refers to the GD by name and never reads them.
 * Blank or missing -> "" (not given). One of PRONOUNS -> that value. Anything else -> null (reject).
 */
export function cleanPronouns(raw: unknown): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  return PRONOUNS.includes(value) ? value : null;
}

export const STATUS_FILTERS = ["all", "draft", "running", "paused", "completed", "stopped"] as const;

/**
 * "10-20", "10 – 20", "10 to 20" -> "10 to 20" so the assistant reads it as words
 * rather than a dash. Anything else is kept as typed.
 */
export function normalizeGuestRange(raw: string): string {
  const s = String(raw ?? "").trim().replace(/\s+/g, " ");
  return s.replace(/(\d)\s*(?:-|–|—|~|\/|to)\s*(\d)/gi, "$1 to $2");
}

/** How a campaign reaches people — the two chips on the start step. */
export const CALL_MODES = { ai: "📞 AI call", missed_call: "📭 VM/SMS" } as const;

export function callModeLabel(mode: string): string {
  return CALL_MODES[mode as keyof typeof CALL_MODES] ?? CALL_MODES.ai;
}
