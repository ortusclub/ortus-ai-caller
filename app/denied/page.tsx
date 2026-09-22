import Link from "next/link";

export default function Denied() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#1e221f] px-4">
      <div className="bg-white rounded-2xl shadow-2xl p-10 max-w-md w-full text-center">
        <h1 className="text-2xl font-serif text-[#12100e] mb-2">Access denied</h1>
        <p className="text-sm text-gray-500 mb-6">
          This tool is only available to Ortus accounts. Make sure you picked your
          Ortus Google profile when signing in.
        </p>
        <Link href="/" className="text-[#b08d4f] underline text-sm">
          Try again
        </Link>
      </div>
    </main>
  );
}
