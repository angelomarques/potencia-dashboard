import { type NextRequest } from "next/server";
import { cmsErrorResponse } from "@/lib/cms/api-helpers";
import { listPublicLooks } from "@/lib/cms/looks-repo";
import { cmsStorageConfigured } from "@/lib/cms/repo";
import { CmsValidationError } from "@/lib/cms/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_CACHE_CONTROL =
  "public, s-maxage=30, stale-while-revalidate=300";

export async function GET(request: NextRequest): Promise<Response> {
  if (!cmsStorageConfigured()) {
    return Response.json(
      { error: "CMS storage is not configured" },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  try {
    const projectSlug = request.nextUrl.searchParams.get("projectSlug")?.trim();
    if (!projectSlug) {
      throw new CmsValidationError("projectSlug is required");
    }

    const looks = await listPublicLooks(projectSlug);

    return Response.json(
      { looks },
      {
        status: 200,
        headers: {
          "Cache-Control": PUBLIC_CACHE_CONTROL,
        },
      },
    );
  } catch (error: unknown) {
    return cmsErrorResponse(error, "[cms/public/looks] failed to list looks", {
      "Cache-Control": "no-store",
    });
  }
}
