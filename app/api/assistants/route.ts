import { NextResponse } from "next/server";
import { currentUserEmail } from "@/lib/auth";
import { listAssistants } from "@/lib/vapi";

export async function GET() {
  if (!(await currentUserEmail())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const assistants = await listAssistants();
    return NextResponse.json({ assistants });
  } catch (e) {
    return NextResponse.json({ assistants: [], error: e instanceof Error ? e.message : String(e) });
  }
}
