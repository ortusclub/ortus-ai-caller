import Link from "next/link";
import Shell from "@/components/shell";
import CampaignView from "@/components/campaign-view";
import { DEFAULT_SMS_TEMPLATE } from "@/lib/engine";

export default async function CampaignPage(props: PageProps<"/campaigns/[id]">) {
  const { id } = await props.params;
  return (
    <Shell>
      <Link href="/" className="text-sm text-gray-500 hover:text-black">
        ← Campaigns
      </Link>
      <CampaignView id={id} defaultSmsTemplate={DEFAULT_SMS_TEMPLATE} />
    </Shell>
  );
}
