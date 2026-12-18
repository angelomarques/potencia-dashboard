import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import {
  contentErrorResponse,
  parseBooleanFilter,
  parseEnumFilter,
} from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  listContentSkills,
  upsertContentSkill,
} from "@/lib/content/repo";
import { isValidSkillScope } from "@/lib/content/types";
import {
  parseJsonObject,
  validateUpsertContentSkillBody,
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
        skills: [],
        storageConfigured: false,
      });
    }

    const { searchParams } = request.nextUrl;
    const scope = parseEnumFilter(
      searchParams.get("scope"),
      isValidSkillScope,
      "scope",
    );
    const includeInactive =
      parseBooleanFilter(
        searchParams.get("includeInactive"),
        "includeInactive",
      ) ?? false;
    const includeInstructions =
      parseBooleanFilter(
        searchParams.get("includeInstructions"),
        "includeInstructions",
      ) ?? false;
    const search = searchParams.get("search")?.trim() || undefined;

    const skills = await listContentSkills({
      scope,
      includeInactive,
      includeInstructions,
      search,
    });

    return NextResponse.json({
      skills,
      storageConfigured: true,
    });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to list content skills");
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
    const input = validateUpsertContentSkillBody(body);
    const { skill, created } = await upsertContentSkill(input, session.user.id);

    return NextResponse.json(
      { skill, created },
      { status: created ? 201 : 200 },
    );
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to upsert content skill");
  }
}
