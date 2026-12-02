#!/usr/bin/env node
/**
 * Potencia Downloads MCP — stdio proxy with local file upload support.
 *
 * Forwards all remote tools to DOWNLOADS_MCP_URL (default
 * https://dashboard.potenciaapps.com.br/api/downloads/mcp) using DOWNLOADS_MCP_TOKEN,
 * and adds `upload_local_file` so large files (e.g. 30+ MB APKs) stream straight
 * from disk to R2 via presigned PUT without passing base64 through the model context.
 *
 *   DOWNLOADS_MCP_TOKEN=kbn_... node scripts/downloads-mcp-stdio.mjs
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import axios from "axios";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const url =
  process.env.DOWNLOADS_MCP_URL ||
  "https://dashboard.potenciaapps.com.br/api/downloads/mcp";
const token = process.env.DOWNLOADS_MCP_TOKEN;
if (!token) {
  console.error("DOWNLOADS_MCP_TOKEN is required");
  process.exit(1);
}

const EXT_INFO = {
  ".apk": {
    contentType: "application/vnd.android.package-archive",
    platform: "android",
  },
  ".ipa": { contentType: "application/octet-stream", platform: "ios" },
  ".zip": { contentType: "application/zip", platform: "other" },
  ".exe": {
    contentType: "application/vnd.microsoft.portable-executable",
    platform: "windows",
  },
  ".msi": { contentType: "application/x-msi", platform: "windows" },
  ".dmg": { contentType: "application/x-apple-diskimage", platform: "macos" },
  ".pkg": { contentType: "application/octet-stream", platform: "macos" },
  ".deb": {
    contentType: "application/vnd.debian.binary-package",
    platform: "linux",
  },
  ".appimage": { contentType: "application/octet-stream", platform: "linux" },
  ".pdf": { contentType: "application/pdf", platform: "other" },
};

const UPLOAD_LOCAL_FILE_TOOL = {
  name: "upload_local_file",
  description:
    "Local stdio helper: streams a local file from disk to R2 via create_upload_url + presigned PUT (with axios), then creates or updates the download record.",
  inputSchema: {
    type: "object",
    required: ["slug", "filePath", "version"],
    properties: {
      slug: {
        type: "string",
        description: "Download slug (lowercase alphanumeric + hyphens).",
      },
      filePath: {
        type: "string",
        description: "Absolute or relative path to the local file to upload.",
      },
      version: {
        type: "string",
        description: "Release version string (e.g. '1.0.2').",
      },
      title: {
        type: "string",
        description:
          "Display title (required when creating a new download; optional on update).",
      },
      description: {
        type: "string",
        description:
          "Card description (required when creating a new download; optional on update).",
      },
      platform: {
        type: "string",
        enum: ["android", "ios", "windows", "macos", "linux", "web", "other"],
        description:
          "Target platform (inferred from file extension when omitted).",
      },
      published: {
        type: "boolean",
        description: "Whether the download should be published (default true on create).",
      },
      sortOrder: {
        type: "integer",
        description: "Optional display sort order (ascending).",
      },
      allowSameVersion: {
        type: "boolean",
        description: "Allow replacing the file without bumping version (default false).",
      },
    },
  },
};

function inferFromExtension(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  return (
    EXT_INFO[ext] || {
      contentType: "application/octet-stream",
      platform: "other",
    }
  );
}

function computeFileSha256(resolvedPath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(resolvedPath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

function parseRemoteResult(result) {
  const text =
    Array.isArray(result?.content) && typeof result.content[0]?.text === "string"
      ? result.content[0].text
      : "";
  if (result?.isError) {
    return { ok: false, error: text || "Remote tool returned an error" };
  }
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, error: `Failed to parse remote response: ${text}` };
  }
}

const remote = new Client({ name: "downloads-mcp-stdio", version: "1.0.0" });
await remote.connect(
  new StreamableHTTPClientTransport(new URL(url), {
    requestInit: {
      headers: { Authorization: `Bearer ${token}` },
    },
  }),
);

const server = new Server(
  { name: "potencia-downloads", version: "1.0.0" },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  const { tools } = await remote.listTools();
  return {
    tools: [...tools, UPLOAD_LOCAL_FILE_TOOL],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const args = { ...(req.params.arguments ?? {}) };
  if (req.params.name !== "upload_local_file") {
    return remote.callTool({ name: req.params.name, arguments: args });
  }

  try {
    const slug = String(args.slug ?? "").trim();
    const version = String(args.version ?? "").trim();
    const rawFilePath = String(args.filePath ?? "").trim();
    if (!slug || !version || !rawFilePath) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: "upload_local_file requires slug, filePath, and version",
          },
        ],
      };
    }

    const resolvedPath = path.resolve(rawFilePath);
    const info = await stat(resolvedPath);
    if (!info.isFile()) {
      return {
        isError: true,
        content: [
          { type: "text", text: `Not a regular file: ${resolvedPath}` },
        ],
      };
    }

    const fileName = path.basename(resolvedPath);
    const inferred = inferFromExtension(fileName);
    const contentType = inferred.contentType;
    const platform =
      typeof args.platform === "string" && args.platform.trim()
        ? args.platform.trim()
        : inferred.platform;

    // Check whether the download slug already exists before uploading so we fail
    // fast if creating a new entry without title/description.
    const existingRes = await remote.callTool({
      name: "get_download",
      arguments: { slug },
    });
    const exists = !existingRes.isError;
    if (!exists) {
      if (
        typeof args.title !== "string" ||
        !args.title.trim() ||
        typeof args.description !== "string" ||
        !args.description.trim()
      ) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Download '${slug}' does not exist yet: title and description are required when creating a new download.`,
            },
          ],
        };
      }
    }

    const sha256 = await computeFileSha256(resolvedPath);

    const presignRes = await remote.callTool({
      name: "create_upload_url",
      arguments: {
        slug,
        version,
        fileName,
        contentType,
        contentLength: info.size,
      },
    });
    const presigned = parseRemoteResult(presignRes);
    if (!presigned.ok) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `create_upload_url failed: ${presigned.error}`,
          },
        ],
      };
    }

    const { uploadUrl, key, headers } = presigned.data;
    console.error(
      `[downloads-mcp-stdio] Uploading ${fileName} (${info.size} bytes) to ${key}...`,
    );

    let lastLoggedPct = -1;
    const putResp = await axios.put(uploadUrl, createReadStream(resolvedPath), {
      headers: {
        ...headers,
        "Content-Length": String(info.size),
      },
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      validateStatus: () => true,
      onUploadProgress: (evt) => {
        const total = evt.total || info.size;
        if (!total) return;
        const pct = Math.min(100, Math.floor((evt.loaded / total) * 100));
        if (pct >= lastLoggedPct + 20 || pct === 100) {
          lastLoggedPct = pct;
          console.error(`[downloads-mcp-stdio] Upload progress: ${pct}%`);
        }
      },
    });

    if (putResp.status < 200 || putResp.status >= 300) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Presigned PUT failed with HTTP ${putResp.status}`,
          },
        ],
      };
    }

    if (exists) {
      const updateArgs = {
        slug,
        version,
        uploadKey: key,
        sha256,
        ...(typeof args.title === "string" && args.title.trim()
          ? { title: args.title.trim() }
          : {}),
        ...(typeof args.description === "string" && args.description.trim()
          ? { description: args.description.trim() }
          : {}),
        ...(typeof args.platform === "string" && args.platform.trim()
          ? { platform: args.platform.trim() }
          : {}),
        ...(typeof args.published === "boolean"
          ? { published: args.published }
          : {}),
        ...(typeof args.sortOrder === "number"
          ? { sortOrder: args.sortOrder }
          : {}),
        ...(typeof args.allowSameVersion === "boolean"
          ? { allowSameVersion: args.allowSameVersion }
          : {}),
      };
      return remote.callTool({ name: "update_download", arguments: updateArgs });
    }

    const createArgs = {
      slug,
      title: String(args.title).trim(),
      description: String(args.description).trim(),
      platform,
      version,
      uploadKey: key,
      sha256,
      ...(typeof args.published === "boolean"
        ? { published: args.published }
        : {}),
      ...(typeof args.sortOrder === "number"
        ? { sortOrder: args.sortOrder }
        : {}),
    };
    return remote.callTool({ name: "create_download", arguments: createArgs });
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }
});

await server.connect(new StdioServerTransport());
