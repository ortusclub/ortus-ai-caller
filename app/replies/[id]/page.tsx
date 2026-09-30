import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/components/shell";
import RepliesInbox from "@/components/replies-inbox";
import { getCampaign } from "@/lib/db";
import { spokenDate } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function CampaignRepliesPage({ params }: PageProps<"/replies/[id]">) {
  const { id } = await params;
  const c = await getCampaign(id);
  if (!c) notFound();

  return (
    <Shell>
      <header className="mb-6">
        <Link href="/replies" className="text-[0.62rem] uppercase tracking-[0.18em] text-gray hover:text-ink">
          ← All campaigns
        </Link>
        <h1 className="display text-[clamp(1.8rem,3vw,2.6rem)] tracking-[0.02em] mt-2">{c.name}</h1>
        <p className="text-[0.85rem] text-gray mt-1">
          {c.event_name}
          {c.event_date && ` · ${spokenDate(c.event_date)}`}
          {c.gd_name && ` · ${c.gd_name}`}
          {c.sms_from_number && ` · texting from ${c.sms_from_number}`}
        </p>
      </header>
      <RepliesInbox campaignId={id} />
    </Shell>
  );
}
