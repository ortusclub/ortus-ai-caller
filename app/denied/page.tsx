import Link from "next/link";

export default function Denied() {
  return (
    <main className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-md">
        <div className="display text-[3.2rem]">Access denied</div>
        <p className="mt-6 text-[0.95rem] text-gray">
          This tool is only available to Ortus accounts. Make sure you picked your Ortus Google profile when signing in.
        </p>
        <Link href="/" className="btn btn-secondary mt-8">
          Try again
        </Link>
      </div>
    </main>
  );
}
