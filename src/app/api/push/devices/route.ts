import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { pushStorageConfigured } from "@/lib/push/repo";
import { registerPushDevice } from "@/lib/push/service";
import { parseExpoPushToken, parsePushPlatform } from "@/lib/push/types";

export const dynamic = "force-dynamic";

export async function PUT(request: NextRequest) {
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

    const body: unknown = await request.json();
    const token =
      body && typeof body === "object" && "token" in body
        ? parseExpoPushToken(body.token)
        : null;
    const platform =
      body && typeof body === "object" && "platform" in body
        ? parsePushPlatform(body.platform)
        : null;

    if (!token || !platform) {
      return NextResponse.json(
        { error: "Expected an Android Expo push token" },
        { status: 400 },
      );
    }

    const device = await registerPushDevice({
      token,
      platform,
      userId: session.user.id,
    });
    return NextResponse.json({ device });
  } catch (error: unknown) {
    console.error("Failed to register push device:", error);
    const message =
      error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
