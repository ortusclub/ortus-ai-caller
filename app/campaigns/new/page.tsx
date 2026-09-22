import Link from "next/link";
import Shell from "@/components/shell";
import NewCampaignForm from "@/components/new-campaign-form";
import { auth } from "@/lib/auth";

export default async function NewCampaign() {
  const session = await auth();
  return (
    <Shell>
      <header className="border-b border-hairline pb-[18px] mb-[22px]">
        <Link href="/" className="btn btn-secondary btn-sm !border-ink mb-4">
          ← Back to campaigns
        </Link>
        <h1 className="display text-[3.2rem] md:text-[4.2rem] mt-1">New campaign</h1>
      </header>
      <NewCampaignForm defaultGdName={session?.user?.name ?? ""} defaultGdEmail={session?.user?.email ?? ""} />
    </Shell>
  );
}
