import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/server";
import { pushStorageConfigured } from "@/lib/push/repo";
import { sendTestPushToUser } from "@/lib/push/service";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const session = await getSession();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!pushStorageConfigured()) {
      return NextResponse.json(
        { error: "Push storage is not configured" },
        { status: 503 },
      );
    }

    const result = await sendTestPushToUser(session.user.id);
    return NextResponse.json(result);
  } catch (error: unknown) {
    console.error("Failed to send test push:", error);
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
