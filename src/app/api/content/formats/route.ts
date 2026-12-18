import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  contentErrorResponse,
  parseBooleanFilter,
  parseEnumFilter,
} from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  listContentFormats,
  upsertContentFormat,
} from "@/lib/content/repo";
import {
  isValidFormatOrientation,
  isValidFormatOutputCategory,
} from "@/lib/content/types";
import {
  parseJsonObject,
  validateUpsertContentFormatBody,
} from "@/lib/content/validation";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!contentStorageConfigured()) {
      return NextResponse.json({
        formats: [],
        storageConfigured: false,
      });
    }

    const { searchParams } = request.nextUrl;
    const outputCategory = parseEnumFilter(
      searchParams.get("outputCategory"),
      isValidFormatOutputCategory,
      "outputCategory",
    );
    const orientation = parseEnumFilter(
      searchParams.get("orientation"),
      isValidFormatOrientation,
      "orientation",
    );
    const niche = searchParams.get("niche")?.trim() || undefined;
    const includeInactive =
      parseBooleanFilter(
        searchParams.get("includeInactive"),
        "includeInactive",
      ) ?? false;
    const search = searchParams.get("search")?.trim() || undefined;

    const formats = await listContentFormats({
      outputCategory,
      orientation,
      niche,
      includeInactive,
      search,
    });

    return NextResponse.json({
      formats,
      storageConfigured: true,
    });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to list content formats");
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!contentStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const body = await parseJsonObject(request);
    const input = validateUpsertContentFormatBody(body);
    const { format, created } = await upsertContentFormat(
      input,
      session.user.id,
    );

    return NextResponse.json(
      { format, created },
      { status: created ? 201 : 200 },
    );
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to upsert content format");
  }
}
