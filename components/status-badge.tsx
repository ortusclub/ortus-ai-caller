const CAMPAIGN_STYLES: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  running: "bg-green-100 text-green-800",
  paused: "bg-amber-100 text-amber-800",
  completed: "bg-blue-100 text-blue-800",
  stopped: "bg-red-100 text-red-700",
};

export default function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${CAMPAIGN_STYLES[status] ?? "bg-gray-100 text-gray-700"}`}
    >
      {status === "running" ? "● running" : status}
    </span>
  );
}

const LEAD_STYLES: Record<string, string> = {
  "Spoke to Human": "bg-green-100 text-green-800",
  Voicemail: "bg-purple-100 text-purple-800",
  "No Answer": "bg-amber-100 text-amber-800",
  "Calling...": "bg-blue-100 text-blue-800 animate-pulse",
  Queued: "bg-sky-50 text-sky-700",
  Pending: "bg-gray-100 text-gray-600",
  "AI Gatekeeper": "bg-orange-100 text-orange-800",
  "Number Failed": "bg-red-100 text-red-700",
  Error: "bg-red-100 text-red-700",
  Cancelled: "bg-gray-100 text-gray-500",
};

export function LeadStatus({ status }: { status: string }) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${LEAD_STYLES[status] ?? "bg-gray-100 text-gray-700"}`}
    >
      {status}
    </span>
  );
}
