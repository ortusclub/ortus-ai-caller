import Link from "next/link";
import Shell from "@/components/shell";
import CampaignView from "@/components/campaign-view";
import { DEFAULT_SMS_TEMPLATE } from "@/lib/engine";

export default async function CampaignPage(props: PageProps<"/campaigns/[id]">) {
  const { id } = await props.params;
  return (
    <Shell>
      <Link href="/" className="btn btn-secondary btn-sm !border-ink mb-5">
        ← Back to campaigns
      </Link>
      <CampaignView id={id} defaultSmsTemplate={DEFAULT_SMS_TEMPLATE} />
    </Shell>
  );
}
