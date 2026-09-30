import Shell from "@/components/shell";
import ReplyCampaigns from "@/components/reply-campaigns";
import { currentViewer } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function RepliesPage() {
  const viewer = await currentViewer();
  return (
    <Shell>
      <header className="mb-6">
        <h1 className="display text-[clamp(2rem,3.4vw,2.9rem)] tracking-[0.02em]">Replies</h1>
        <p className="text-[0.85rem] text-gray mt-1">
          Pick a campaign to read and answer its replies.
          {viewer?.admin ? " You're an admin, so you see everyone's." : ""}
        </p>
      </header>
      <ReplyCampaigns me={viewer?.email ?? ""} admin={Boolean(viewer?.admin)} />
    </Shell>
  );
}
