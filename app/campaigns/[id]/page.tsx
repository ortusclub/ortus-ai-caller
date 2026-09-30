import Link from "next/link";
import Shell from "@/components/shell";
import CampaignView from "@/components/campaign-view";
import { DEFAULT_SMS_TEMPLATE } from "@/lib/engine";
import { currentViewer, ownsCampaign } from "@/lib/auth";
import { getCampaign } from "@/lib/db";

export default async function CampaignPage(props: PageProps<"/campaigns/[id]">) {
  const { id } = await props.params;
  const viewer = await currentViewer();
  const campaign = viewer ? await getCampaign(id) : null;
  const mine = Boolean(viewer && campaign && ownsCampaign(viewer, campaign));
  return (
    <Shell>
      <Link href="/" className="btn btn-secondary btn-sm !border-ink mb-5">
        ← Back to campaigns
      </Link>
      {mine ? (
        <CampaignView id={id} defaultSmsTemplate={DEFAULT_SMS_TEMPLATE} />
      ) : (
        <div className="card p-12 text-center text-gray text-[0.95rem]">
          This campaign belongs to someone else. Ask them, or an admin, to share what you need.
        </div>
      )}
    </Shell>
  );
}
