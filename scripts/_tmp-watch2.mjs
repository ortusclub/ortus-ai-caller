import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL);
for (let i = 0; i < 20; i++) {
  const ringing = await sql`select l.position from leads l join campaigns c on c.id=l.campaign_id
    where c.name='JLL_KL' and l.status='Calling...' order by l.position`;
  const [{ q }] = await sql`select count(*)::int as q from leads l join campaigns c on c.id=l.campaign_id
    where c.name='JLL_KL' and l.status='Queued'`;
  const [c] = await sql`select status, calls_this_run, status_note from campaigns where name='JLL_KL'`;
  console.log(new Date().toLocaleTimeString(), "| ringing:", ringing.length, ringing.map(r=>r.position).join(",") || "-",
    "| queued:", q, "|", c.status, "run:", c.calls_this_run);
  await new Promise(r => setTimeout(r, 6000));
}
