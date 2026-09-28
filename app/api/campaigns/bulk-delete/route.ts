import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { sql } from "@/lib/db";

export const maxDuration = 60;

/** Delete several campaigns (and their leads/results). Running ones must be stopped first. */
export async function POST(req: Request) {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((i): i is string => typeof i === "string") : [];
  if (!ids.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  if (ids.length > 200) return NextResponse.json({ error: "Select 200 or fewer at a time" }, { status: 400 });

  const running = (await sql`select name from campaigns where id = any(${ids}::uuid[]) and status = 'running'`) as {
    name: string;
  }[];
  if (running.length) {
    return NextResponse.json(
      { error: `Stop these before deleting: ${running.map((r) => r.name).join(", ")}` },
      { status: 409 },
    );
  }

  const deleted = await sql`delete from campaigns where id = any(${ids}::uuid[]) returning id`;
  return NextResponse.json({ ok: true, deleted: deleted.length });
}
