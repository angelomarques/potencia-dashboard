import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  CMS_ARTICLE_STATUSES,
  CMS_LINK_RELATIONS,
  CMS_STATUS_META,
  CMS_LINK_RELATION_META,
  estimateReadingTimeMinutes,
  isValidCmsArticleStatus,
  isValidCmsLinkRelation,
  slugifyCmsTitle,
} from "../types";
import {
  CmsValidationError,
  normalizeCmsSlug,
  parseCmsLocale,
  parseCmsReadingTime,
  parseCmsTags,
  parseCmsTimestampMs,
  resolveArticleSlug,
  validateCmsUrl,
  validateCreateCmsArticleBody,
  validateCreateCmsLinkBody,
  validateCreateCmsLookBody,
  validateUpdateCmsArticleBody,
  validateUpdateCmsLookBody,
} from "../validation";

describe("Website CMS - Domain Helpers & Type Guards", () => {
  it("slugifies titles including Portuguese diacritics and punctuation", () => {
    expect(slugifyCmsTitle("Automação Jurídica com IA!")).toBe(
      "automacao-juridica-com-ia",
    );
    expect(slugifyCmsTitle("  Hello---World  2026  ")).toBe("hello-world-2026");
    expect(slugifyCmsTitle("São Paulo & Brasília: Guia Prático")).toBe(
      "sao-paulo-brasilia-guia-pratico",
    );
    expect(slugifyCmsTitle("!!!")).toBe("");
    const longSlug = slugifyCmsTitle("word ".repeat(40));
    expect(longSlug.length).toBeLessThanOrEqual(120);
    expect(longSlug.endsWith("-")).toBe(false);
  });

  it("estimates reading time at 200 words per minute with a minimum of 1 minute", () => {
    expect(estimateReadingTimeMinutes("")).toBe(1);
    expect(estimateReadingTimeMinutes("   \n\t  ")).toBe(1);
    expect(estimateReadingTimeMinutes("Short intro paragraph.")).toBe(1);

    const words200 = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    expect(estimateReadingTimeMinutes(words200)).toBe(1);

    const words201 = Array.from({ length: 201 }, (_, i) => `word${i}`).join(" ");
    expect(estimateReadingTimeMinutes(words201)).toBe(2);

    const markdownHeavy = [
      "# Title Heading",
      "Check [this guide](https://example.com/very/long/url/with/many/segments) and ![alt text](https://cdn.example.com/img.png).",
      "```ts",
      "const count = 42;",
      "```",
    ].join("\n\n");
    expect(estimateReadingTimeMinutes(markdownHeavy)).toBe(1);
  });

  it("exposes complete metadata registries and guards for statuses and link relations", () => {
    for (const status of CMS_ARTICLE_STATUSES) {
      expect(isValidCmsArticleStatus(status)).toBe(true);
      expect(CMS_STATUS_META[status].label.length).toBeGreaterThan(0);
    }
    expect(isValidCmsArticleStatus("deleted")).toBe(false);
    expect(isValidCmsArticleStatus(null)).toBe(false);

    for (const rel of CMS_LINK_RELATIONS) {
      expect(isValidCmsLinkRelation(rel)).toBe(true);
      expect(CMS_LINK_RELATION_META[rel].label.length).toBeGreaterThan(0);
    }
    expect(isValidCmsLinkRelation("unknown")).toBe(false);
  });
});

describe("Website CMS - Validation Edge Cases", () => {
  it("normalizes and validates slugs strictly", () => {
    expect(normalizeCmsSlug("My-Post-2026")).toBe("my-post-2026");
    expect(resolveArticleSlug("Lançamento Lawa 2.0")).toBe(
      "lancamento-lawa-2-0",
    );
    expect(resolveArticleSlug("Custom Title", "  Custom-Slug  ")).toBe(
      "custom-slug",
    );

    expect(() => normalizeCmsSlug("")).toThrow(CmsValidationError);
    expect(() => normalizeCmsSlug("has spaces")).toThrow(CmsValidationError);
    expect(() => normalizeCmsSlug("../traversal")).toThrow(CmsValidationError);
    expect(() => normalizeCmsSlug("double--hyphen")).toThrow(
      CmsValidationError,
    );
    expect(() => normalizeCmsSlug("-leading")).toThrow(CmsValidationError);
    expect(() => resolveArticleSlug("???")).toThrow(CmsValidationError);
  });

  it("validates URLs for http(s) and relative paths while rejecting unsafe schemes", () => {
    expect(
      validateCmsUrl("https://potenciaapps.com.br/blog/post", "canonicalUrl"),
    ).toBe("https://potenciaapps.com.br/blog/post");
    expect(validateCmsUrl("/images/cover.png", "coverImageUrl")).toBe(
      "/images/cover.png",
    );
    expect(validateCmsUrl("   ", "coverImageUrl")).toBeNull();
    expect(validateCmsUrl(null, "coverImageUrl")).toBeNull();

    expect(() =>
      validateCmsUrl("//evil.example.com/x.png", "coverImageUrl"),
    ).toThrow(CmsValidationError);
    expect(() =>
      validateCmsUrl("javascript:alert(1)", "coverImageUrl"),
    ).toThrow(CmsValidationError);
    expect(() =>
      validateCmsUrl("data:text/html,<script>", "coverImageUrl"),
    ).toThrow(CmsValidationError);
    expect(() =>
      validateCmsUrl("https://example.com/with space", "canonicalUrl"),
    ).toThrow(CmsValidationError);
    expect(() =>
      validateCmsUrl("/images/cover.png", "photoUrl", {
        allowRelativePath: false,
      }),
    ).toThrow(CmsValidationError);
  });

  it("validates look create and update bodies with https piece URLs", () => {
    const created = validateCreateCmsLookBody({
      projectSlug: "fashion-kingdom",
      character: "Hermione",
      lookNumber: 1,
      pieces: [
        {
          name: "Cardigan",
          photoUrl: "https://cdn.example.com/cardigan.jpg",
          affiliateUrl: "https://onelink.shein.com/64/example",
        },
      ],
    });
    expect(created.slug).toBeUndefined();
    expect(created.character).toBe("Hermione");
    expect(created.pieces?.[0]?.slug).toBe("cardigan");

    expect(() =>
      validateCreateCmsLookBody({
        projectSlug: "fashion-kingdom",
        character: "Hermione",
        lookNumber: 1,
        pieces: [
          {
            name: "Cardigan",
            photoUrl: "/relative.jpg",
            affiliateUrl: "https://onelink.shein.com/64/example",
          },
        ],
      }),
    ).toThrow(CmsValidationError);

    const updated = validateUpdateCmsLookBody({
      status: "published",
    });
    expect(updated.status).toBe("published");
    expect(updated.pieces).toBeUndefined();
  });

  it("validates locales, tags, reading times, timestamps, and request payloads", () => {
    expect(parseCmsLocale("pt-BR")).toBe("pt-BR");
    expect(parseCmsLocale("en")).toBe("en");
    expect(() => parseCmsLocale("invalid locale!")).toThrow(CmsValidationError);

    expect(parseCmsTags(["ai", " legal ", "ai", ""])).toEqual(["ai", "legal"]);
    expect(() => parseCmsTags("not-array")).toThrow(CmsValidationError);
    expect(() => parseCmsTags([123])).toThrow(CmsValidationError);

    expect(parseCmsReadingTime(5)).toBe(5);
    expect(() => parseCmsReadingTime(0)).toThrow(CmsValidationError);
    expect(() => parseCmsReadingTime(2.5)).toThrow(CmsValidationError);

    expect(parseCmsTimestampMs("2026-07-01T12:00:00.000Z", "publishedAt")).toBe(
      Date.parse("2026-07-01T12:00:00.000Z"),
    );
    expect(() => parseCmsTimestampMs("not-a-date", "scheduledFor")).toThrow(
      CmsValidationError,
    );

    const createParsed = validateCreateCmsArticleBody({
      projectSlug: "lawa",
      title: "Guia Completo",
      status: "in_review",
      featured: true,
      tags: ["law", "ai"],
    });
    expect(createParsed.projectSlug).toBe("lawa");
    expect(createParsed.featured).toBe(true);

    const updateParsed = validateUpdateCmsArticleBody({
      slug: "Novo-Slug",
      bodyMarkdown: "# Heading\n\nContent",
    });
    expect(updateParsed.slug).toBe("novo-slug");

    expect(
      validateCreateCmsLinkBody({
        contentItemId: "ci_123",
        relationType: "companion",
      }),
    ).toEqual({
      mode: "link",
      contentItemId: "ci_123",
      relationType: "companion",
    });

    expect(
      validateCreateCmsLinkBody({
        createStudioItem: true,
        mediaType: "video",
        generatorTool: "hyperframes",
        targetPlatforms: ["youtube", "x", "youtube"],
      }),
    ).toEqual({
      mode: "create",
      title: undefined,
      mediaType: "video",
      generatorTool: "hyperframes",
      targetPlatforms: ["youtube", "x"],
      relationType: "promotion",
      caption: undefined,
      sourcePrompt: undefined,
    });
  });

  it("ships valid SQL statements in 0014_cms_articles.sql", async () => {
    const raw = await readFile(
      resolve(process.cwd(), "migrations/0014_cms_articles.sql"),
      "utf8",
    );
    const statements = splitSql(raw);
    expect(statements).toHaveLength(6);
  });

  it("ships valid SQL statements in 0017_cms_looks.sql", async () => {
    const raw = await readFile(
      resolve(process.cwd(), "migrations/0017_cms_looks.sql"),
      "utf8",
    );
    const statements = splitSql(raw);
    expect(statements).toHaveLength(4);
  });
});
