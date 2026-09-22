import Link from "next/link";
import { auth, isAllowedEmail, signIn, signOut } from "@/lib/auth";

/** Server component: sign-in gate + app header. Renders children only for Ortus accounts. */
export default async function Shell({ children }: { children: React.ReactNode }) {
  const session = await auth();

  if (!session || !isAllowedEmail(session.user?.email)) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#1e221f] px-4">
        <div className="bg-white rounded-2xl shadow-2xl p-10 max-w-md w-full text-center">
          <p className="text-xs tracking-[0.25em] text-[#b08d4f] font-bold uppercase">The Ortus Club</p>
          <h1 className="text-3xl mt-2 mb-1 font-serif text-[#12100e]">AI Caller</h1>
          <p className="text-sm text-gray-500 mb-8">
            Upload your invite list and let Alex follow up by phone.
          </p>
          <form
            action={async () => {
              "use server";
              await signIn("google");
            }}
          >
            <button
              type="submit"
              className="w-full rounded-lg bg-[#484d49] text-white py-3 font-medium hover:bg-[#12100e] transition-colors"
            >
              Sign in with your Ortus Google account
            </button>
          </form>
          <p className="text-xs text-gray-400 mt-4">Access is limited to Ortus email accounts.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f4f4f2]">
      <header className="bg-[#1e221f] text-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <Link href="/">
            <p className="text-[10px] tracking-[0.25em] text-[#f7be68] font-bold uppercase">The Ortus Club</p>
            <h1 className="text-xl font-serif">AI Caller</h1>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-gray-300 hidden sm:inline">{session.user?.email}</span>
            <form
              action={async () => {
                "use server";
                await signOut();
              }}
            >
              <button className="text-gray-400 hover:text-white underline" type="submit">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="max-w-6xl mx-auto px-6 py-8">{children}</div>
    </main>
  );
}
