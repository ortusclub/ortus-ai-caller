import Link from "next/link";
import Shell from "@/components/shell";
import NewCampaignForm from "@/components/new-campaign-form";
import { auth } from "@/lib/auth";

export default async function NewCampaign() {
  const session = await auth();
  return (
    <Shell>
      <Link href="/" className="text-sm text-gray-500 hover:text-black">
        ← Campaigns
      </Link>
      <h2 className="text-2xl font-serif text-[#12100e] mt-2 mb-6">New campaign</h2>
      <NewCampaignForm defaultGdName={session?.user?.name ?? ""} defaultGdEmail={session?.user?.email ?? ""} />
    </Shell>
  );
}
