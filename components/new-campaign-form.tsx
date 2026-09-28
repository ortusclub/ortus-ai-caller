"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CsvUpload, { type UploadLead } from "./csv-upload";
import CampaignFields, { emptyCampaign, isComplete, type CampaignValues } from "./campaign-fields";

export default function NewCampaignForm({
  defaultGdName,
  defaultGdEmail,
}: {
  defaultGdName: string;
  defaultGdEmail: string;
}) {
  const router = useRouter();
  const [f, setF] = useState<CampaignValues>(() => emptyCampaign(defaultGdName, defaultGdEmail));
  const [leads, setLeads] = useState<UploadLead[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const canSubmit = isComplete(f) && leads.length > 0 && !saving;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...f,
          leads,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create the campaign");
      router.push(`/campaigns/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <section className="card px-[26px] py-[22px]">
        <div className="flex items-baseline gap-3 mb-6">
          <span className="display text-[1.6rem] text-gold">I.</span>
          <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Campaign & event details</h3>
        </div>
        <CampaignFields values={f} onChange={setF} />
      </section>

      <section className="card px-[26px] py-[22px]">
        <div className="flex items-baseline gap-3 mb-6">
          <span className="display text-[1.6rem] text-gold">II.</span>
          <h3 className="text-[0.78rem] font-semibold uppercase tracking-[0.26em]">Upload CSV</h3>
        </div>
        <CsvUpload onChange={setLeads} />
      </section>

      {error && <p className="text-[0.85rem] text-bad">{error}</p>}
      <div className="flex flex-wrap items-center gap-5">
        <button type="submit" disabled={!canSubmit} className="btn btn-primary">
          {saving ? "Creating…" : `Create campaign${leads.length ? ` (${leads.length} leads)` : ""}`}
        </button>
        <span className="text-[0.75rem] text-gray">Nothing is called yet: you&apos;ll choose when to start on the next screen.</span>
      </div>
    </form>
  );
}
