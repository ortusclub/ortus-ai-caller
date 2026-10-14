import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const allowedDomains = (process.env.ALLOWED_DOMAINS ?? "ortusclub.com,ortus.solutions")
  .split(",")
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean);

/**
 * Admins see every campaign; everyone else sees only the ones they created or are the GD
 * on. Override in Vercel with ADMIN_EMAILS if the list changes.
 */
export const ADMIN_EMAILS = (
  process.env.ADMIN_EMAILS || "stevenj@ortusclub.com,sam@ortusclub.com,mickey@ortusclub.com,ej@ortusclub.com"
)
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export function isAdmin(email: string | null | undefined): boolean {
  return Boolean(email) && ADMIN_EMAILS.includes(email!.toLowerCase());
}

export function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const domain = email.split("@")[1]?.toLowerCase();
  return allowedDomains.includes(domain);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  ],
  callbacks: {
    signIn({ user }) {
      return isAllowedEmail(user.email);
    },
  },
  pages: {
    error: "/denied",
  },
});

/** Returns the signed-in Ortus user's email, or null if not signed in / not allowed. */
export async function currentUserEmail(): Promise<string | null> {
  const session = await auth();
  const email = session?.user?.email;
  return isAllowedEmail(email) ? email! : null;
}

export type Viewer = { email: string; admin: boolean };

/** The signed-in user and whether they can see everyone's campaigns. */
export async function currentViewer(): Promise<Viewer | null> {
  const email = await currentUserEmail();
  return email ? { email, admin: isAdmin(email) } : null;
}

/** Constant-time string compare (avoids leaking the token via timing). */
function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  // timingSafeEqual throws on length mismatch, so gate on length first.
  if (bufA.length !== bufB.length) return false;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require("node:crypto").timingSafeEqual(bufA, bufB);
}

/**
 * Viewer for an API request, from EITHER:
 *  - a trusted machine caller (the Ortus Outreach desktop app): a valid
 *    `Authorization: Bearer <AI_CALLER_API_TOKEN>` plus an `x-operator-email`
 *    header naming the operator it's acting as. The token proves the app is
 *    trusted; the operator email drives the same per-operator ownership scoping
 *    a human session would. Mirrors the scraper engine's shared-token bridge.
 *  - otherwise, the Google (Auth.js) session (`currentViewer()`).
 * Returns null when neither authenticates.
 */
export async function resolveViewer(req: Request): Promise<Viewer | null> {
  const token = (process.env.AI_CALLER_API_TOKEN || "").trim();
  const header = req.headers.get("authorization") || "";
  if (token && header.startsWith("Bearer ")) {
    const given = header.slice(7).trim();
    if (timingSafeEqualStr(given, token)) {
      const email = (req.headers.get("x-operator-email") || "").trim().toLowerCase();
      // A valid token still needs a known, allowed operator to act as — we never
      // fall through to the session when the token was presented.
      return email && isAllowedEmail(email) ? { email, admin: isAdmin(email) } : null;
    }
    // Bad token presented → reject outright, don't try the session.
    return null;
  }
  return currentViewer();
}

/** Email variant of resolveViewer(), for routes that only need the operator email. */
export async function resolveUserEmail(req: Request): Promise<string | null> {
  return (await resolveViewer(req))?.email ?? null;
}

/**
 * The value to compare campaign ownership against in a query: an admin gets '', which the
 * queries read as "no restriction".
 */
export function scopeEmail(v: Viewer): string {
  return v.admin ? "" : v.email;
}

/** Can this person open this campaign? */
export function ownsCampaign(v: Viewer, c: { created_by: string; gd_email: string }): boolean {
  const me = v.email.toLowerCase();
  return v.admin || c.created_by.toLowerCase() === me || c.gd_email.toLowerCase() === me;
}
