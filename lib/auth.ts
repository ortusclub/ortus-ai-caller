import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const allowedDomains = (process.env.ALLOWED_DOMAINS ?? "ortusclub.com,ortus.solutions")
  .split(",")
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean);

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
