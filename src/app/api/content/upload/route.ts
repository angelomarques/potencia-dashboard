import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  buildContentR2Key,
  ContentValidationError,
  MAX_CONTENT_UPLOAD_BYTES,
  parseRequiredString,
  parseUploadPurpose,
  resolveAndValidateAttachmentContentType,
  resolveAndValidateMediaContentType,
} from "@/lib/content/validation";
import { putR2Object } from "@/lib/r2/client";
import { r2Configured } from "@/lib/r2/config";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!r2Configured()) {
      return NextResponse.json(
        { error: "R2 is not configured (CLOUDFLARE_R2_* / R2_* env)" },
        { status: 503 },
      );
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Invalid multipart/form-data request" },
        { status: 400 },
      );
    }

    const projectSlug = parseRequiredString(
      form.get("projectSlug"),
      "projectSlug",
      64,
    );
    const purpose = parseUploadPurpose(form.get("purpose"));
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file is required" }, { status: 400 });
    }

    if (file.size <= 0) {
      return NextResponse.json(
        { error: "Uploaded file cannot be empty" },
        { status: 400 },
      );
    }

    if (file.size > MAX_CONTENT_UPLOAD_BYTES) {
      throw new ContentValidationError(
        `File size exceeds maximum allowed size of ${MAX_CONTENT_UPLOAD_BYTES} bytes (100 MB)`,
        413,
      );
    }

    const filename = file.name || "upload";
    const contentType =
      purpose === "attachment"
        ? resolveAndValidateAttachmentContentType(file.type, filename)
        : resolveAndValidateMediaContentType(file.type, filename);

    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.byteLength <= 0) {
      return NextResponse.json(
        { error: "Uploaded file cannot be empty" },
        { status: 400 },
      );
    }
    if (buf.byteLength > MAX_CONTENT_UPLOAD_BYTES) {
      throw new ContentValidationError(
        `File size exceeds maximum allowed size of ${MAX_CONTENT_UPLOAD_BYTES} bytes (100 MB)`,
        413,
      );
    }

    const r2Key = buildContentR2Key(projectSlug, filename, { purpose });
    await putR2Object({
      key: r2Key,
      body: buf,
      contentType,
      contentLength: buf.byteLength,
    });

    const mediaUrl = `/api/content/media?key=${encodeURIComponent(r2Key)}`;
    return NextResponse.json(
      {
        r2Key,
        mediaUrl,
        fileUrl: mediaUrl,
        fileName: filename,
        contentType,
        sizeBytes: buf.byteLength,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to upload content media");
  }
}
