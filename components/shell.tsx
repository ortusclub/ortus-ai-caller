import { auth, isAllowedEmail, signIn, signOut } from "@/lib/auth";
import { SidebarNav, ThemeToggle } from "./sidebar-nav";

function Wordmark({ size = "text-[2.4rem]" }: { size?: string }) {
  return (
    <div className={`display ${size} tracking-[0.02em]`}>
      Ortus <span>AI Caller</span>
    </div>
  );
}

/** Server component: sign-in gate + Outreach-style app shell (sidebar + main). */
export default async function Shell({ children }: { children: React.ReactNode }) {
  const session = await auth();

  if (!session || !isAllowedEmail(session.user?.email)) {
    return (
      <main className="min-h-screen flex items-center justify-center px-6">
        <div className="w-full max-w-md">
          <Wordmark size="text-[clamp(3rem,5.2vw,4.6rem)]" />
          <p className="label mt-3">Vapi · Command Deck</p>
          <p className="mt-10 text-[0.95rem] text-gray">
            Upload your invite list and let Alex follow up by phone.
          </p>
          <form
            className="mt-8"
            action={async () => {
              "use server";
              await signIn("google");
            }}
          >
            <button type="submit" className="btn btn-primary w-full">
              Sign in with your Ortus Google account
            </button>
          </form>
          <p className="label mt-4" style={{ letterSpacing: "0.14em" }}>
            Access limited to Ortus accounts
          </p>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen md:grid md:grid-cols-[280px_minmax(0,1fr)]">
      <aside className="md:sticky md:top-0 md:h-screen flex flex-col border-b md:border-b-0 md:border-r border-hairline">
        <div className="px-7 py-8 border-b border-hairline">
          <Wordmark />
          <div className="label mt-1">Vapi · Twilio</div>
        </div>
        <SidebarNav />
        <div className="mt-auto px-7 py-5 border-t border-hairline space-y-4">
          <ThemeToggle />
          <div>
            <div className="label">Signed in</div>
            <div className="text-[0.8rem] mt-1 truncate">{session.user?.email}</div>
            <form
              action={async () => {
                "use server";
                await signOut();
              }}
            >
              <button className="mt-2 text-[0.62rem] uppercase tracking-[0.18em] text-gray hover:text-ink" type="submit">
                Sign out →
              </button>
            </form>
          </div>
        </div>
      </aside>
      <main className="min-w-0 px-6 md:px-14 pt-7 pb-8">{children}</main>
    </div>
  );
}
