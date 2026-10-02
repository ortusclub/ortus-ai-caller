"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Message = {
  id: string;
  direction: "outbound" | "inbound";
  body: string;
  sent_by: string;
  from_number: string;
  created_at: string;
};

// One SMS segment. Past this a message is split and billed (and counted) as several,
// so we warn — the sheet's notes box says the same — but we never block the send.
const SEGMENT = 160;

function when(ts: string) {
  return new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** The full text history with one lead, plus a box to reply by hand. */
export default function Conversation({
  leadId,
  phone,
  onSent,
}: {
  leadId: string;
  phone: string;
  onSent?: () => void;
}) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [from, setFrom] = useState("");
  const [cantText, setCantText] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/leads/${leadId}/messages`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not load the conversation");
      setMessages(j.messages ?? []);
      setFrom(j.from || "");
      setCantText(j.cantText ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setMessages([]);
    }
  }, [leadId]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (messages?.length) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/leads/${leadId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not send");
      setDraft("");
      await load();
      onSent?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  const segments = Math.ceil(draft.length / SEGMENT) || 1;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 mb-1.5">
        <div className="label">Conversation</div>
        <div className="text-[0.6rem] uppercase tracking-[0.16em] text-gray">
          {phone}
          {from && ` · from ${from}`}
        </div>
      </div>

      <div className="border border-hairline">
        <div className="max-h-72 overflow-auto px-4 py-3 space-y-3">
          {messages === null && <p className="text-[0.8rem] text-gray">Loading…</p>}
          {messages?.length === 0 && <p className="text-[0.8rem] text-gray italic">No texts with this lead yet.</p>}
          {messages?.map((m) => {
            const ours = m.direction === "outbound";
            return (
              <div key={m.id} className={`flex ${ours ? "justify-end" : "justify-start"}`}>
                <div className="max-w-[78%]">
                  <div
                    className="px-3 py-2 text-[0.82rem] leading-[1.6] whitespace-pre-wrap border"
                    style={
                      ours
                        ? { background: "var(--gold-tint-bg)", borderColor: "var(--hairline)" }
                        : { background: "var(--bg)", borderColor: "var(--hairline)" }
                    }
                  >
                    {m.body}
                  </div>
                  <div
                    className={`mt-1 text-[0.6rem] uppercase tracking-[0.14em] text-gray ${ours ? "text-right" : ""}`}
                  >
                    {ours ? (m.sent_by ? m.sent_by.split("@")[0] : "Automated") : "They replied"} · {when(m.created_at)}
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {/* No reply box for a number that can't receive one — offering it only invites a
            message that Twilio would reject. */}
        {cantText ? (
          <div className="border-t border-hairline px-4 py-3 text-[0.8rem] text-gray">{cantText}</div>
        ) : (
        <div className="border-t border-hairline px-4 py-3">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") send();
            }}
            rows={2}
            placeholder="Write a reply…"
            className="field w-full !py-1 resize-y"
            aria-label="Reply to this lead"
          />
          <div className="flex flex-wrap items-center justify-between gap-3 mt-2">
            <span className="text-[0.68rem] text-gray tabular-nums">
              {draft.length}/{SEGMENT}
              {segments > 1 && (
                <span className="text-warn"> · sends as {segments} texts (each one counts against the daily limit)</span>
              )}
            </span>
            <button onClick={send} disabled={sending || !draft.trim()} className="btn btn-primary btn-sm">
              {sending ? "Sending…" : "Send"}
            </button>
          </div>
          {error && <p className="text-[0.78rem] text-bad mt-2">{error}</p>}
        </div>
        )}
      </div>
    </div>
  );
}
