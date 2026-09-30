import Shell from "@/components/shell";
import RepliesInbox from "@/components/replies-inbox";

export const dynamic = "force-dynamic";

export default function RepliesPage() {
  return (
    <Shell>
      <header className="mb-6">
        <h1 className="display text-[clamp(2rem,3.4vw,2.9rem)] tracking-[0.02em]">Replies</h1>
        <p className="text-[0.85rem] text-gray mt-1">
          Everyone who has texted back. Pick a conversation to answer it here.
        </p>
      </header>
      <RepliesInbox />
    </Shell>
  );
}
