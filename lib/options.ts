// Choices shared by the new-campaign form and the API.
export const PRONOUNS = ["He/Him", "She/Her", "They/Them"];

export const STATUS_FILTERS = ["all", "draft", "running", "paused", "completed", "stopped"] as const;

/**
 * "10-20", "10 – 20", "10 to 20" -> "10 to 20" so the assistant reads it as words
 * rather than a dash. Anything else is kept as typed.
 */
export function normalizeGuestRange(raw: string): string {
  const s = String(raw ?? "").trim().replace(/\s+/g, " ");
  return s.replace(/(\d)\s*(?:-|–|—|~|\/|to)\s*(\d)/gi, "$1 to $2");
}
