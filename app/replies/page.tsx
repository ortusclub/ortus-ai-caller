import Shell from "@/components/shell";
import ReplyCampaigns from "@/components/reply-campaigns";
import { currentUserEmail } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function RepliesPage() {
  const me = (await currentUserEmail()) ?? "";
  return (
    <Shell>
      <header className="mb-6">
        <h1 className="display text-[clamp(2rem,3.4vw,2.9rem)] tracking-[0.02em]">Replies</h1>
        <p className="text-[0.85rem] text-gray mt-1">Pick a campaign to read and answer its replies.</p>
      </header>
      <ReplyCampaigns me={me} />
    </Shell>
  );
}
