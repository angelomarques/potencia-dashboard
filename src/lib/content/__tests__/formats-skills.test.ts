import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { POST as createContent } from "@/app/api/content/route";
import {
  GET as getContent,
  PATCH as patchContent,
} from "@/app/api/content/[id]/route";
import {
  GET as listFormatsRoute,
  POST as upsertFormatRoute,
} from "@/app/api/content/formats/route";
import {
  DELETE as deleteFormatRoute,
  GET as getFormatRoute,
  PATCH as patchFormatRoute,
} from "@/app/api/content/formats/[id]/route";
import {
  GET as listSkillsRoute,
  POST as upsertSkillRoute,
} from "@/app/api/content/skills/route";
import {
  DELETE as deleteSkillRoute,
  GET as getSkillRoute,
  PATCH as patchSkillRoute,
} from "@/app/api/content/skills/[id]/route";
import {
  createContentItem,
  deleteContentFormat,
  deleteContentSkill,
  getContentFormat,
  getContentItemById,
  getContentSkill,
  listContentFormats,
  listContentSkills,
  listContentSkillsBySlugs,
  mapContentFormatRow,
  mapContentSkillRow,
  updateContentFormatById,
  updateContentItem,
  updateContentSkillById,
  upsertContentFormat,
  upsertContentSkill,
} from "../repo";
import {
  FORMAT_ORIENTATIONS,
  FORMAT_OUTPUT_CATEGORIES,
  FORMAT_SCENE_ARCHITECTURES,
  SKILL_SCOPES,
  isValidFormatOrientation,
  isValidFormatOutputCategory,
  isValidFormatSceneArchitecture,
  isValidSkillScope,
} from "../types";
import {
  ContentValidationError,
  contentSlugSchema,
  validateContentEntityLookup,
  validateUpdateContentFormatBody,
  validateUpdateContentSkillBody,
  validateUpsertContentFormatBody,
  validateUpsertContentSkillBody,
} from "../validation";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb, getMockSession, setMockSession } = vi.hoisted(
  () => {
    let dbInstance: SqliteDbInstance | null = null;
    let sessionValue: {
      user: { id: string; name: string; email: string };
    } | null = null;
    return {
      getTestDb: () => dbInstance,
      setTestDb: (inst: SqliteDbInstance | null) => {
        dbInstance = inst;
      },
      getMockSession: () => sessionValue,
      setMockSession: (
        val: { user: { id: string; name: string; email: string } } | null,
      ) => {
        sessionValue = val;
      },
    };
  },
);

vi.mock("@/lib/auth/server", () => ({
  getSession: async () => getMockSession(),
}));

vi.mock("@/lib/db/d1-http", () => ({
  d1Query: async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.query<T>(sql, params);
  },
  d1Batch: async (statements: { sql: string; params?: unknown[] }[]) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.batch(statements);
  },
}));

function readMigration(rel: string): string[] {
  return splitSql(readFileSync(path.resolve(process.cwd(), rel), "utf8"));
}

function createSqliteTestDb(): SqliteDbInstance {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrations = [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0012_ai_content_studio.sql"),
    ...readMigration("migrations/0013_content_attachments.sql"),
    ...readMigration("migrations/0015_content_formats_and_skills.sql"),
  ];
  for (const stmt of migrations) {
    db.exec(stmt);
  }

  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_angelo", "Angelo", "angelo@potencia.test", 1000, 1000);

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ results: T[]; meta?: Record<string, unknown> }> => {
    const st = db.prepare(sql);
    if (st.columns().length > 0) {
      return { results: st.all(...params) as T[] };
    }
    const r = st.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };

  const batch = async (
    statements: { sql: string; params?: unknown[] }[],
  ): Promise<void> => {
    db.exec("BEGIN");
    try {
      for (const s of statements) {
        const st = db.prepare(s.sql);
        const params = s.params ?? [];
        if (st.columns().length > 0) {
          st.all(...params);
        } else {
          st.run(...params);
        }
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  return { db, query, batch };
}

function nextReq(
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) {
  return new NextRequest(url, init);
}

describe("Migration 0015_content_formats_and_skills.sql", () => {
  it("defines content_formats, content_skills, all 5 indexes, and alters content_items", () => {
    const statements = readMigration(
      "migrations/0015_content_formats_and_skills.sql",
    );
    expect(statements).toHaveLength(8);
    expect(statements[0]).toMatch(/CREATE TABLE IF NOT EXISTS content_formats/i);
    expect(statements[1]).toMatch(/CREATE TABLE IF NOT EXISTS content_skills/i);
    expect(statements[2]).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_content_formats_slug/i,
    );
    expect(statements[3]).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_content_formats_output_category/i,
    );
    expect(statements[4]).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_content_formats_is_active/i,
    );
    expect(statements[5]).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_content_skills_slug/i,
    );
    expect(statements[6]).toMatch(
      /CREATE INDEX IF NOT EXISTS idx_content_skills_scope/i,
    );
    expect(statements[7]).toMatch(
      /ALTER TABLE content_items ADD COLUMN format_slug TEXT/i,
    );
  });
});

describe("Content Formats & Skills - Validation & Guards", () => {
  it("validates domain enums and guards", () => {
    for (const o of FORMAT_ORIENTATIONS) {
      expect(isValidFormatOrientation(o)).toBe(true);
    }
    expect(isValidFormatOrientation("4:3")).toBe(false);

    for (const cat of FORMAT_OUTPUT_CATEGORIES) {
      expect(isValidFormatOutputCategory(cat)).toBe(true);
    }
    expect(isValidFormatOutputCategory("podcast")).toBe(false);

    for (const arch of FORMAT_SCENE_ARCHITECTURES) {
      expect(isValidFormatSceneArchitecture(arch)).toBe(true);
    }
    expect(isValidFormatSceneArchitecture("custom_engine")).toBe(false);

    for (const scope of SKILL_SCOPES) {
      expect(isValidSkillScope(scope)).toBe(true);
    }
    expect(isValidSkillScope("workspace")).toBe(false);
  });

  it("normalizes and enforces slug rules", () => {
    expect(contentSlugSchema.parse("  Explainer_Short-1  ")).toBe(
      "explainer_short-1",
    );
    expect(() => contentSlugSchema.parse("")).toThrow();
    expect(() => contentSlugSchema.parse("   ")).toThrow();
    expect(() => contentSlugSchema.parse("-leading-dash")).toThrow();
    expect(() => contentSlugSchema.parse("has space")).toThrow();
    expect(() => contentSlugSchema.parse("a".repeat(129))).toThrow();
  });

  it("rejects invalid formats, pacing bounds, empty orientations, invalid enums, and missing fields", () => {
    expect(() =>
      validateUpsertContentFormatBody({
        name: "Missing slug",
        engine: "hyperframes",
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentFormatBody({
        slug: "missing-engine",
        name: "Missing engine",
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentFormatBody({
        slug: "bad slug!",
        name: "Bad Slug",
        engine: "hyperframes",
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentFormatBody({
        slug: "bad-orientations",
        name: "Empty Orientations",
        engine: "hyperframes",
        orientations: [],
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentFormatBody({
        slug: "bad-enum",
        name: "Bad Output Category",
        engine: "hyperframes",
        outputCategory: "podcast",
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentFormatBody({
        slug: "bad-arch",
        name: "Bad Scene Arch",
        engine: "hyperframes",
        sceneArchitecture: "invalid_arch",
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentFormatBody({
        slug: "neg-pacing",
        name: "Negative Pacing",
        engine: "hyperframes",
        pacingMinSec: -0.5,
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentFormatBody({
        slug: "inverted-pacing",
        name: "Inverted Pacing",
        engine: "hyperframes",
        pacingMinSec: 5,
        pacingMaxSec: 2,
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpdateContentFormatBody({
        pacingMinSec: 6,
        pacingMaxSec: 3,
      }),
    ).toThrow(ContentValidationError);

    const deduped = validateUpsertContentFormatBody({
      slug: "  Valid_Slug ",
      name: "Valid Format",
      engine: "hyperframes",
      orientations: ["9:16", "16:9", "9:16"],
      skills: [" s1 ", "s1", ""],
      supportedNiches: [" Legal ", "legal", "Legal"],
    });
    expect(deduped.slug).toBe("valid_slug");
    expect(deduped.orientations).toEqual(["9:16", "16:9"]);
    expect(deduped.skills).toEqual(["s1"]);
    expect(deduped.supportedNiches).toEqual(["Legal", "legal"]);
  });

  it("rejects invalid skill payloads and empty entity lookups", () => {
    expect(() =>
      validateUpsertContentSkillBody({ name: "Missing slug" }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpsertContentSkillBody({
        slug: "bad-scope",
        name: "Bad Scope",
        scope: "team",
      }),
    ).toThrow(ContentValidationError);

    expect(() =>
      validateUpdateContentSkillBody({ scope: "invalid" }),
    ).toThrow(ContentValidationError);

    expect(() => validateContentEntityLookup({})).toThrow(
      ContentValidationError,
    );
    expect(validateContentEntityLookup({ slug: "  Kinetic_Type  " })).toEqual({
      slug: "kinetic_type",
    });
  });
});

describe("Content Formats & Skills - Repository (SQLite)", () => {
  let instance: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";

    instance = createSqliteTestDb();
    setTestDb(instance);
  });

  afterEach(() => {
    setTestDb(null);
    instance.db.close();
  });

  it("performs idempotent upsert by slug/id, conflict checks, updates, filtering, and deletion for formats", async () => {
    const first = await upsertContentFormat(
      {
        slug: "Explainer-Short",
        name: "Explainer Short",
        orientations: ["9:16", "1:1"],
        defaultOrientation: "9:16",
        lengthRange: "45-60s",
        engine: "hyperframes",
        skills: ["kinetic-type", "b-roll"],
        outputCategory: "shorts",
        supportedNiches: ["legaltech", "fintech"],
        sceneArchitecture: "single_hyperframes",
        pacingMinSec: 1.5,
        pacingMaxSec: 3.5,
        animationNotes: "Fast hook zoom",
        scriptTemplate: "Hook / Body / CTA",
      },
      "user_angelo",
    );
    expect(first.created).toBe(true);
    expect(first.format.id).toMatch(/^fmt_/);
    expect(first.format.slug).toBe("explainer-short");
    expect(first.format.createdBy).toBe("user_angelo");

    // Upsert by slug updates existing row, preserves id/createdBy/createdAt, keeps omitted optional fields
    const bySlugUpdate = await upsertContentFormat({
      slug: "explainer-short",
      name: "Explainer Short v2",
      engine: "hyperframes",
    });
    expect(bySlugUpdate.created).toBe(false);
    expect(bySlugUpdate.format.id).toBe(first.format.id);
    expect(bySlugUpdate.format.createdBy).toBe("user_angelo");
    expect(bySlugUpdate.format.createdAt).toBe(first.format.createdAt);
    expect(bySlugUpdate.format.orientations).toEqual(["9:16", "1:1"]);
    expect(bySlugUpdate.format.animationNotes).toBe("Fast hook zoom");
    expect(bySlugUpdate.format.pacingMinSec).toBe(1.5);
    expect(bySlugUpdate.format.pacingMaxSec).toBe(3.5);

    // Upsert with invalid effective pacing (new pacingMinSec > existing pacingMaxSec) throws 400
    await expect(
      upsertContentFormat({
        slug: "explainer-short",
        name: "Explainer Short v2",
        engine: "hyperframes",
        pacingMinSec: 4.5,
      }),
    ).rejects.toThrow(ContentValidationError);

    // Create second format with custom id & schema defaults
    const second = await upsertContentFormat({
      id: "fmt_custom_doc",
      slug: "deep-dive-doc",
      name: "Deep Dive Doc",
      engine: "ffmpeg",
      outputCategory: "docs",
      isActive: false,
    });
    expect(second.created).toBe(true);
    expect(second.format.id).toBe("fmt_custom_doc");
    expect(second.format.orientations).toEqual(["16:9"]);
    expect(second.format.defaultOrientation).toBe("16:9");
    expect(second.format.pacingMinSec).toBe(2.0);
    expect(second.format.pacingMaxSec).toBe(4.0);
    expect(second.format.isActive).toBe(false);

    // Conflict when id and slug match two different existing rows
    await expect(
      upsertContentFormat({
        id: first.format.id,
        slug: "deep-dive-doc",
        name: "Conflict",
        engine: "hyperframes",
      }),
    ).rejects.toThrow(ContentValidationError);

    // Upsert by id can rename slug when not conflicting
    const renamed = await upsertContentFormat({
      id: "fmt_custom_doc",
      slug: "deep-dive-doc-v2",
      name: "Deep Dive Doc v2",
      engine: "ffmpeg",
    });
    expect(renamed.created).toBe(false);
    expect(renamed.format.slug).toBe("deep-dive-doc-v2");
    expect(renamed.format.isActive).toBe(false);

    // updateContentFormatById checks missing (404 error), slug conflict (400), and effective pacing
    await expect(
      updateContentFormatById("fmt_missing", { name: "Nope" }),
    ).rejects.toThrow("Content format not found");
    await expect(
      updateContentFormatById("fmt_custom_doc", { slug: "explainer-short" }),
    ).rejects.toThrow(ContentValidationError);
    await expect(
      updateContentFormatById(first.format.id, { pacingMaxSec: 1.0 }),
    ).rejects.toThrow(ContentValidationError);

    const patched = await updateContentFormatById(first.format.id, {
      pacingMaxSec: 5.0,
    });
    expect(patched.pacingMaxSec).toBe(5.0);

    // Filtering
    expect(await listContentFormats()).toHaveLength(1);
    expect(
      await listContentFormats({ includeInactive: true }),
    ).toHaveLength(2);
    expect(
      await listContentFormats({
        outputCategory: "shorts",
        orientation: "1:1",
        niche: "FINTECH",
        search: "hook",
      }),
    ).toHaveLength(1);
    expect(await listContentFormats({ niche: "fin" })).toHaveLength(0);
    expect(
      await listContentFormats({ orientation: "16:9" }),
    ).toHaveLength(0);
    expect(
      await listContentFormats({
        outputCategory: "docs",
        includeInactive: true,
      }),
    ).toHaveLength(1);

    // Delete by id and by slug
    expect(await deleteContentFormat({ id: "fmt_missing" })).toBeNull();
    expect(await deleteContentFormat({ slug: "explainer-short" })).toEqual({
      id: first.format.id,
    });
    expect(await getContentFormat({ id: first.format.id })).toBeNull();
    expect(await deleteContentFormat({ id: "fmt_custom_doc" })).toEqual({
      id: "fmt_custom_doc",
    });
  });

  it("performs idempotent upsert, conflict checks, lightweight listing, and deletion for skills", async () => {
    const first = await upsertContentSkill(
      {
        slug: "Kinetic-Type",
        name: "Kinetic Type",
        description: "Punchy captions",
        scope: "local",
        sourcePath: ".agents/skills/kinetic/SKILL.md",
        instructionsMarkdown: "# Full markdown instructions",
        tags: ["typography", "motion"],
      },
      "user_angelo",
    );
    expect(first.created).toBe(true);
    expect(first.skill.id).toMatch(/^skl_/);

    const second = await upsertContentSkill({
      id: "skl_global_sound",
      slug: "sound-design",
      name: "Sound Design",
      scope: "global",
      instructionsMarkdown: "Mix stems at -14 LUFS",
      isActive: false,
    });
    expect(second.created).toBe(true);

    // Idempotent upsert by slug keeps instructionsMarkdown when omitted
    const updated = await upsertContentSkill({
      slug: "kinetic-type",
      name: "Kinetic Type Pro",
    });
    expect(updated.created).toBe(false);
    expect(updated.skill.id).toBe(first.skill.id);
    expect(updated.skill.instructionsMarkdown).toBe(
      "# Full markdown instructions",
    );

    // Conflict when id and slug refer to different skills
    await expect(
      upsertContentSkill({
        id: first.skill.id,
        slug: "sound-design",
        name: "Conflict",
      }),
    ).rejects.toThrow(ContentValidationError);

    // updateContentSkillById guards
    await expect(
      updateContentSkillById("skl_missing", { name: "Nope" }),
    ).rejects.toThrow("Content skill not found");
    await expect(
      updateContentSkillById("skl_global_sound", { slug: "kinetic-type" }),
    ).rejects.toThrow(ContentValidationError);

    const patched = await updateContentSkillById(first.skill.id, {
      sourcePath: null,
    });
    expect(patched.sourcePath).toBeNull();

    // listContentSkills omits instructionsMarkdown unless includeInstructions: true
    const light = await listContentSkills({ search: "punchy" });
    expect(light).toHaveLength(1);
    expect(light[0]?.instructionsMarkdown).toBe("");

    const full = await listContentSkills({
      scope: "global",
      includeInactive: true,
      includeInstructions: true,
    });
    expect(full).toHaveLength(1);
    expect(full[0]?.instructionsMarkdown).toBe("Mix stems at -14 LUFS");

    // listContentSkillsBySlugs returns full instructions for matching slugs
    const bySlugs = await listContentSkillsBySlugs([
      "KINETIC-TYPE",
      "sound-design",
      "nonexistent",
    ]);
    expect(bySlugs).toHaveLength(2);
    expect(
      bySlugs.find((s) => s.slug === "kinetic-type")?.instructionsMarkdown,
    ).toBe("# Full markdown instructions");

    expect(await deleteContentSkill({ slug: "kinetic-type" })).toEqual({
      id: first.skill.id,
    });
    expect(await getContentSkill({ id: first.skill.id })).toBeNull();
    expect(await deleteContentSkill({ id: "skl_missing" })).toBeNull();
  });

  it("safely handles malformed JSON and invalid enum values in DB rows", () => {
    const mappedFormat = mapContentFormatRow({
      id: "fmt_corrupt",
      slug: "corrupt-format",
      name: "Corrupt",
      orientations_json: "{not valid json",
      default_orientation: "bad_ratio",
      length_range: "",
      engine: "hyperframes",
      skills_json: '{"not":"an array"}',
      output_category: "invalid_cat",
      supported_niches_json: "invalid",
      scene_architecture: "invalid_arch",
      pacing_min_sec: Number.NaN,
      pacing_max_sec: Number.NaN,
      animation_notes: "",
      script_template: "",
      is_active: 0,
      created_by: null,
      created_at: 1000,
      updated_at: 2000,
    });
    expect(mappedFormat.orientations).toEqual(["16:9"]);
    expect(mappedFormat.defaultOrientation).toBe("16:9");
    expect(mappedFormat.skills).toEqual([]);
    expect(mappedFormat.supportedNiches).toEqual([]);
    expect(mappedFormat.outputCategory).toBe("shorts");
    expect(mappedFormat.sceneArchitecture).toBe("single_hyperframes");
    expect(mappedFormat.pacingMinSec).toBe(2.0);
    expect(mappedFormat.pacingMaxSec).toBe(4.0);
    expect(mappedFormat.isActive).toBe(false);

    const mappedSkill = mapContentSkillRow({
      id: "skl_corrupt",
      slug: "corrupt-skill",
      name: "Corrupt Skill",
      description: "",
      scope: "invalid_scope",
      source_path: null,
      instructions_markdown: "",
      tags_json: "{broken",
      is_active: 1,
      created_by: null,
      created_at: 1000,
      updated_at: 2000,
    });
    expect(mappedSkill.scope).toBe("local");
    expect(mappedSkill.tags).toEqual([]);
    expect(mappedSkill.isActive).toBe(true);
  });

  it("persists formatSlug on content_items (create, update, clear to null)", async () => {
    const created = await createContentItem(
      {
        projectSlug: "lawa",
        title: "Case Explainer",
        generatorTool: "hyperframes",
        formatSlug: "explainer-short",
      },
      "user_angelo",
    );
    expect(created.formatSlug).toBe("explainer-short");

    const fetched = await getContentItemById(created.id);
    expect(fetched?.formatSlug).toBe("explainer-short");

    const updated = await updateContentItem(created.id, {
      formatSlug: "brand-loop",
    });
    expect(updated.formatSlug).toBe("brand-loop");

    const cleared = await updateContentItem(created.id, {
      formatSlug: null,
    });
    expect(cleared.formatSlug).toBeNull();
  });
});

describe("Content Formats & Skills - Authenticated REST API Routes", () => {
  let instance: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";

    instance = createSqliteTestDb();
    setTestDb(instance);
    setMockSession({
      user: {
        id: "user_angelo",
        name: "Angelo",
        email: "angelo@potencia.test",
      },
    });
  });

  afterEach(() => {
    setTestDb(null);
    instance.db.close();
  });

  it("enforces session authentication (401) across all formats & skills endpoints", async () => {
    setMockSession(null);

    const responses = await Promise.all([
      listFormatsRoute(nextReq("http://localhost:3000/api/content/formats")),
      upsertFormatRoute(
        nextReq("http://localhost:3000/api/content/formats", {
          method: "POST",
          body: JSON.stringify({
            slug: "s",
            name: "n",
            engine: "hyperframes",
          }),
        }),
      ),
      getFormatRoute(
        nextReq("http://localhost:3000/api/content/formats/fmt_1"),
        { params: Promise.resolve({ id: "fmt_1" }) },
      ),
      patchFormatRoute(
        nextReq("http://localhost:3000/api/content/formats/fmt_1", {
          method: "PATCH",
          body: JSON.stringify({ name: "Updated" }),
        }),
        { params: Promise.resolve({ id: "fmt_1" }) },
      ),
      deleteFormatRoute(
        nextReq("http://localhost:3000/api/content/formats/fmt_1", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "fmt_1" }) },
      ),
      listSkillsRoute(nextReq("http://localhost:3000/api/content/skills")),
      upsertSkillRoute(
        nextReq("http://localhost:3000/api/content/skills", {
          method: "POST",
          body: JSON.stringify({ slug: "s", name: "n" }),
        }),
      ),
      getSkillRoute(
        nextReq("http://localhost:3000/api/content/skills/skl_1"),
        { params: Promise.resolve({ id: "skl_1" }) },
      ),
      patchSkillRoute(
        nextReq("http://localhost:3000/api/content/skills/skl_1", {
          method: "PATCH",
          body: JSON.stringify({ name: "Updated" }),
        }),
        { params: Promise.resolve({ id: "skl_1" }) },
      ),
      deleteSkillRoute(
        nextReq("http://localhost:3000/api/content/skills/skl_1", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "skl_1" }) },
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it("supports CRUD, filtering, validation (400), and 404 on /api/content/formats and /api/content/skills", async () => {
    // 400 on invalid format body & query filters
    const badFormatPost = await upsertFormatRoute(
      nextReq("http://localhost:3000/api/content/formats", {
        method: "POST",
        body: JSON.stringify({
          slug: "bad-pacing",
          name: "Bad",
          engine: "hyperframes",
          pacingMinSec: 5,
          pacingMaxSec: 1,
        }),
      }),
    );
    expect(badFormatPost.status).toBe(400);

    const badFormatFilter = await listFormatsRoute(
      nextReq(
        "http://localhost:3000/api/content/formats?outputCategory=invalid",
      ),
    );
    expect(badFormatFilter.status).toBe(400);

    const badSkillFilter = await listSkillsRoute(
      nextReq("http://localhost:3000/api/content/skills?scope=invalid"),
    );
    expect(badSkillFilter.status).toBe(400);

    // 404 on missing resources
    expect(
      (
        await getFormatRoute(
          nextReq("http://localhost:3000/api/content/formats/fmt_missing"),
          { params: Promise.resolve({ id: "fmt_missing" }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await patchFormatRoute(
          nextReq("http://localhost:3000/api/content/formats/fmt_missing", {
            method: "PATCH",
            body: JSON.stringify({ name: "Nope" }),
          }),
          { params: Promise.resolve({ id: "fmt_missing" }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await deleteFormatRoute(
          nextReq("http://localhost:3000/api/content/formats/fmt_missing", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "fmt_missing" }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await getSkillRoute(
          nextReq("http://localhost:3000/api/content/skills/skl_missing"),
          { params: Promise.resolve({ id: "skl_missing" }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await patchSkillRoute(
          nextReq("http://localhost:3000/api/content/skills/skl_missing", {
            method: "PATCH",
            body: JSON.stringify({ name: "Nope" }),
          }),
          { params: Promise.resolve({ id: "skl_missing" }) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await deleteSkillRoute(
          nextReq("http://localhost:3000/api/content/skills/skl_missing", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "skl_missing" }) },
        )
      ).status,
    ).toBe(404);

    // Create & update skill
    const createSkillRes = await upsertSkillRoute(
      nextReq("http://localhost:3000/api/content/skills", {
        method: "POST",
        body: JSON.stringify({
          slug: "beat-cut",
          name: "Beat Cut",
          scope: "local",
          instructionsMarkdown: "# Beat Cut\nCut on transient peaks.",
        }),
      }),
    );
    expect(createSkillRes.status).toBe(201);
    const skillJson = await createSkillRes.json();
    expect(skillJson.created).toBe(true);
    const skillId = skillJson.skill.id;

    const listSkillsLightRes = await listSkillsRoute(
      nextReq("http://localhost:3000/api/content/skills?scope=local"),
    );
    expect(listSkillsLightRes.status).toBe(200);
    const lightSkills = (await listSkillsLightRes.json()).skills;
    expect(lightSkills).toHaveLength(1);
    expect(lightSkills[0].instructionsMarkdown).toBe("");

    const listSkillsFullRes = await listSkillsRoute(
      nextReq(
        "http://localhost:3000/api/content/skills?includeInstructions=true",
      ),
    );
    expect(
      (await listSkillsFullRes.json()).skills[0].instructionsMarkdown,
    ).toContain("# Beat Cut");

    const patchSkillRes = await patchSkillRoute(
      nextReq(`http://localhost:3000/api/content/skills/${skillId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: "Beat Cut v2" }),
      }),
      { params: Promise.resolve({ id: skillId }) },
    );
    expect(patchSkillRes.status).toBe(200);
    expect((await patchSkillRes.json()).skill.name).toBe("Beat Cut v2");

    const getSkillRes = await getSkillRoute(
      nextReq(`http://localhost:3000/api/content/skills/${skillId}`),
      { params: Promise.resolve({ id: skillId }) },
    );
    expect(getSkillRes.status).toBe(200);
    expect((await getSkillRes.json()).skill.instructionsMarkdown).toContain(
      "# Beat Cut",
    );

    // Create & update format
    const createFormatRes = await upsertFormatRoute(
      nextReq("http://localhost:3000/api/content/formats", {
        method: "POST",
        body: JSON.stringify({
          slug: "launch-reel",
          name: "Launch Reel",
          engine: "hyperframes",
          orientations: ["9:16"],
          skills: ["beat-cut"],
          outputCategory: "shorts",
          supportedNiches: ["saas"],
        }),
      }),
    );
    expect(createFormatRes.status).toBe(201);
    const fmtJson = await createFormatRes.json();
    const fmtId = fmtJson.format.id;
    expect(fmtJson.format.defaultOrientation).toBe("9:16");

    // Idempotent POST on same slug returns 200 and created: false
    const upsertAgainRes = await upsertFormatRoute(
      nextReq("http://localhost:3000/api/content/formats", {
        method: "POST",
        body: JSON.stringify({
          slug: "launch-reel",
          name: "Launch Reel Updated",
          engine: "hyperframes",
        }),
      }),
    );
    expect(upsertAgainRes.status).toBe(200);
    const upsertAgainJson = await upsertAgainRes.json();
    expect(upsertAgainJson.created).toBe(false);
    expect(upsertAgainJson.format.id).toBe(fmtId);

    const listFormatsRes = await listFormatsRoute(
      nextReq(
        "http://localhost:3000/api/content/formats?outputCategory=shorts&orientation=9:16&niche=saas",
      ),
    );
    expect(listFormatsRes.status).toBe(200);
    expect((await listFormatsRes.json()).formats).toHaveLength(1);

    const getFormatRes = await getFormatRoute(
      nextReq(`http://localhost:3000/api/content/formats/${fmtId}`),
      { params: Promise.resolve({ id: fmtId }) },
    );
    expect(getFormatRes.status).toBe(200);
    const getFormatJson = await getFormatRes.json();
    expect(getFormatJson.format.id).toBe(fmtId);
    expect(getFormatJson.skillRecords).toHaveLength(1);
    expect(getFormatJson.skillRecords[0].slug).toBe("beat-cut");

    const patchFormatRes = await patchFormatRoute(
      nextReq(`http://localhost:3000/api/content/formats/${fmtId}`, {
        method: "PATCH",
        body: JSON.stringify({ pacingMaxSec: 6.0 }),
      }),
      { params: Promise.resolve({ id: fmtId }) },
    );
    expect(patchFormatRes.status).toBe(200);
    expect((await patchFormatRes.json()).format.pacingMaxSec).toBe(6.0);

    // Content item API supports formatSlug
    const itemRes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "lawa",
          title: "Reel 1",
          formatSlug: "launch-reel",
        }),
      }),
    );
    expect(itemRes.status).toBe(201);
    const itemId = (await itemRes.json()).item.id;

    const patchItemRes = await patchContent(
      nextReq(`http://localhost:3000/api/content/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ formatSlug: null }),
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(patchItemRes.status).toBe(200);
    expect((await patchItemRes.json()).item.formatSlug).toBeNull();

    const getItemRes = await getContent(
      nextReq(`http://localhost:3000/api/content/${itemId}`),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect((await getItemRes.json()).item.formatSlug).toBeNull();

    // Delete format & skill
    const delFormatRes = await deleteFormatRoute(
      nextReq(`http://localhost:3000/api/content/formats/${fmtId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: fmtId }) },
    );
    expect(delFormatRes.status).toBe(200);
    expect(await delFormatRes.json()).toEqual({ deleted: true, id: fmtId });

    const delSkillRes = await deleteSkillRoute(
      nextReq(`http://localhost:3000/api/content/skills/${skillId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: skillId }) },
    );
    expect(delSkillRes.status).toBe(200);
    expect(await delSkillRes.json()).toEqual({ deleted: true, id: skillId });
  });
});
