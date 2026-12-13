import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import { validateMediaR2Key } from "@/lib/content/validation";
import { presignR2GetUrl } from "@/lib/r2/client";
import { r2Configured } from "@/lib/r2/config";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const key = validateMediaR2Key(request.nextUrl.searchParams.get("key"));

    if (!r2Configured()) {
      return NextResponse.json(
        { error: "R2 is not configured (CLOUDFLARE_R2_* / R2_* env)" },
        { status: 503 },
      );
    }

    const { url } = await presignR2GetUrl({
      key,
      expiresInSeconds: 900,
    });

    const response = NextResponse.redirect(url, 302);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to presign content media");
  }
}
