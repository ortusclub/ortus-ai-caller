// Outlined pill tags with a status dot, as in the Outreach app's .row-tag / status dots:
// green = running/reached, blue = informational, gold = queued/in progress, red = stopped/failed.

const CAMPAIGN: Record<string, { color: string; dot?: "solid" | "pulse" | "ring" }> = {
  draft: { color: "var(--gray)", dot: "ring" },
  running: { color: "var(--green)", dot: "pulse" },
  paused: { color: "var(--warn)", dot: "solid" },
  completed: { color: "var(--blue)", dot: "solid" },
  stopped: { color: "var(--red)", dot: "solid" },
};

function Dot({ kind }: { kind?: "solid" | "pulse" | "ring" }) {
  if (!kind) return null;
  if (kind === "ring") return <span className="inline-block h-[7px] w-[7px] rounded-full border border-current" aria-hidden />;
  return (
    <span
      className={`inline-block h-[7px] w-[7px] rounded-full bg-current ${kind === "pulse" ? "animate-pulse" : ""}`}
      aria-hidden
    />
  );
}

export default function StatusBadge({ status }: { status: string }) {
  const s = CAMPAIGN[status] ?? { color: "var(--gray)" };
  return (
    <span className="tag" style={{ color: s.color }}>
      <Dot kind={s.dot} />
      {status}
    </span>
  );
}

const LEAD: Record<string, { color: string; dot?: "solid" | "pulse" | "ring" }> = {
  "Spoke to Human": { color: "var(--green)", dot: "solid" },
  Voicemail: { color: "var(--blue)", dot: "solid" },
  "No Answer": { color: "var(--warn)", dot: "solid" },
  "Calling...": { color: "var(--green)", dot: "pulse" }, // live now; gold is reserved for "Next up"
  Queued: { color: "var(--gray)", dot: "ring" },
  Pending: { color: "var(--gray-faint)", dot: "ring" },
  "AI Gatekeeper": { color: "var(--stop)", dot: "solid" },
  "Hung Up (≤30s)": { color: "var(--stop)", dot: "solid" },
  "Number Failed": { color: "var(--red)", dot: "solid" },
  Error: { color: "var(--red)", dot: "solid" },
  Skipped: { color: "var(--gray)", dot: "ring" },
  Cancelled: { color: "var(--gray-faint)" },
};

export function LeadStatus({ status, next }: { status: string; next?: boolean }) {
  // `next` marks the lead the dispatcher will pick up on its next tick, so a long queue
  // shows where the campaign has got to rather than a flat wall of "Queued".
  const s = next ? { color: "var(--gold)", dot: "pulse" as const } : LEAD[status] ?? { color: "var(--gray)" };
  return (
    <span className="tag" style={{ color: s.color }}>
      <Dot kind={s.dot} />
      {next ? "Next up" : status === "Calling..." ? "Calling" : status}
    </span>
  );
}
