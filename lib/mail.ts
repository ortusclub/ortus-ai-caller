// Email goes out through a small Apps Script web app (MailApp), the same pattern the
// Inbound site's form endpoint uses. Source: ~/Documents/ai-caller-mailer.gs
// Set MAILER_URL + MAILER_SECRET in Vercel; without them, sending is skipped.

export function mailerConfigured(): boolean {
  return Boolean(process.env.MAILER_URL && process.env.MAILER_SECRET);
}

export async function sendMail(opts: { to: string; subject: string; body: string; replyTo?: string }): Promise<boolean> {
  if (!mailerConfigured()) {
    console.warn("sendMail skipped: MAILER_URL/MAILER_SECRET not set");
    return false;
  }
  try {
    const res = await fetch(process.env.MAILER_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...opts, secret: process.env.MAILER_SECRET }),
      cache: "no-store",
    });
    const text = await res.text();
    // Apps Script answers 200 with {ok:false,...} for its own errors.
    const ok = res.ok && /"ok"\s*:\s*true/.test(text);
    if (!ok) console.error("sendMail failed:", res.status, text.slice(0, 200));
    return ok;
  } catch (e) {
    console.error("sendMail error:", e);
    return false;
  }
}
