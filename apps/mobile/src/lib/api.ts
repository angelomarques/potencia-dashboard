import { parseLeadOutreachMetrics } from "./home-metrics";
import { parsePendingDueTasks } from "./pending-tasks";
import type {
  ApiResult,
  DashboardProject,
  PushDevice,
  EditorSession,
  FullBoard,
  KanbanCard,
  LeadOutreachMetrics,
  PendingDueTask,
  ProductionGraph,
  ProductionNode,
  SessionUser,
  VideoComposition,
  YoutubeChannel,
  YoutubeVideo,
} from "./types";

function defaultApiBase(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, "");
  }
  return "https://dashboard.potenciaapps.com.br";
}

export const API_BASE_URL = defaultApiBase();

function cookieHeaderFromResponse(response: Response): string {
  const headers = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const list =
    typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  if (list.length > 0) {
    return list
      .map((entry) => entry.split(";")[0]?.trim() ?? "")
      .filter(Boolean)
      .join("; ");
  }
  const single = response.headers.get("set-cookie");
  if (!single) {
    return "";
  }
  return single.split(";")[0]?.trim() ?? "";
}

async function parseError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
    ) {
      return body.error;
    }
    if (
      body &&
      typeof body === "object" &&
      "message" in body &&
      typeof body.message === "string"
    ) {
      return body.message;
    }
  } catch {
    // ignore
  }
  return `Request failed (${response.status})`;
}

async function request<T>(
  path: string,
  init: RequestInit & { cookieHeader?: string } = {},
): Promise<ApiResult<T>> {
  const { cookieHeader, headers: initHeaders, ...rest } = init;
  const headers = new Headers(initHeaders);
  headers.set("Accept", "application/json");
  if (rest.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Origin", API_BASE_URL);
  if (cookieHeader) {
    headers.set("Cookie", cookieHeader);
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers,
      credentials: "include",
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await parseError(response),
      };
    }
    if (response.status === 204) {
      return { ok: true, data: undefined as T };
    }
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch (error: unknown) {
    return {
      ok: false,
      status: 0,
      error:
        error instanceof Error
          ? error.message
          : `Could not reach ${API_BASE_URL}`,
    };
  }
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<
  ApiResult<{ user: SessionUser; cookieHeader: string }>
> {
  const headers = new Headers();
  headers.set("Accept", "application/json");
  headers.set("Content-Type", "application/json");
  headers.set("Origin", API_BASE_URL);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/auth/sign-in/email`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ email, password }),
    });
  } catch (error: unknown) {
    return {
      ok: false,
      status: 0,
      error:
        error instanceof Error
          ? error.message
          : `Could not reach ${API_BASE_URL}`,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: await parseError(response),
    };
  }

  const body: unknown = await response.json();
  let cookieHeader = cookieHeaderFromResponse(response);

  if (
    body &&
    typeof body === "object" &&
    "token" in body &&
    typeof body.token === "string" &&
    body.token.length > 0
  ) {
    cookieHeader = cookieHeader
      ? cookieHeader
      : `better-auth.session_token=${body.token}`;
  }

  const userCandidate =
    body && typeof body === "object" && "user" in body
      ? body.user
      : body && typeof body === "object" && "data" in body
        ? (body.data as { user?: unknown })?.user
        : null;

  if (!cookieHeader) {
    return {
      ok: false,
      status: 500,
      error: "The API did not return a session cookie. Check BETTER_AUTH_URL.",
    };
  }

  if (
    !userCandidate ||
    typeof userCandidate !== "object" ||
    !("id" in userCandidate) ||
    !("email" in userCandidate)
  ) {
    const session = await getSession(cookieHeader);
    if (!session.ok) {
      return session;
    }
    return {
      ok: true,
      data: { user: session.data, cookieHeader },
    };
  }

  const user = userCandidate as {
    id: unknown;
    name?: unknown;
    email: unknown;
  };
  if (typeof user.id !== "string" || typeof user.email !== "string") {
    return { ok: false, status: 500, error: "Invalid session payload" };
  }

  return {
    ok: true,
    data: {
      cookieHeader,
      user: {
        id: user.id,
        email: user.email,
        name: typeof user.name === "string" ? user.name : user.email,
      },
    },
  };
}

export async function getSession(
  cookieHeader: string,
): Promise<ApiResult<SessionUser>> {
  const result = await request<{
    user?: { id?: unknown; name?: unknown; email?: unknown };
    session?: unknown;
  }>("/api/auth/get-session", { cookieHeader });
  if (!result.ok) {
    return result;
  }
  const user = result.data.user;
  if (
    !user ||
    typeof user.id !== "string" ||
    typeof user.email !== "string"
  ) {
    return { ok: false, status: 401, error: "No session" };
  }
  return {
    ok: true,
    data: {
      id: user.id,
      email: user.email,
      name: typeof user.name === "string" ? user.name : user.email,
    },
  };
}

export function registerPushDevice(
  cookieHeader: string,
  input: { token: string; platform: "android" },
): Promise<ApiResult<{ device: PushDevice }>> {
  return request("/api/push/devices", {
    method: "PUT",
    cookieHeader,
    body: JSON.stringify(input),
  });
}

export function sendTestPush(
  cookieHeader: string,
): Promise<ApiResult<{ sent: number }>> {
  return request("/api/push/test", {
    method: "POST",
    cookieHeader,
    body: JSON.stringify({}),
  });
}

export async function signOutRemote(cookieHeader: string): Promise<void> {
  await request("/api/auth/sign-out", {
    method: "POST",
    cookieHeader,
    body: JSON.stringify({}),
  });
}

export function fetchProjects(
  cookieHeader: string,
): Promise<ApiResult<{ projects: DashboardProject[] }>> {
  return request("/api/projects", { cookieHeader });
}

export async function fetchLeadOutreachMetrics(
  cookieHeader: string,
): Promise<ApiResult<LeadOutreachMetrics>> {
  const result = await request<unknown>("/api/leads/metrics", { cookieHeader });
  if (!result.ok) {
    return result;
  }
  const metrics = parseLeadOutreachMetrics(result.data);
  if (!metrics) {
    return {
      ok: false,
      status: 0,
      error: "Lead metrics response was invalid",
    };
  }
  return { ok: true, data: metrics };
}

export async function fetchPendingDueTasks(
  cookieHeader: string,
  dueFromMs: number,
  dueToMs: number,
): Promise<ApiResult<PendingDueTask[]>> {
  const result = await request<unknown>(
    `/api/tasks?pending=1&dueFrom=${dueFromMs}&dueTo=${dueToMs}`,
    { cookieHeader },
  );
  if (!result.ok) {
    return result;
  }
  return { ok: true, data: parsePendingDueTasks(result.data) };
}

export function fetchProductionGraph(
  cookieHeader: string,
  slug: string,
): Promise<ApiResult<{ project: DashboardProject; graph: ProductionGraph }>> {
  return request(
    `/api/production-graphs/${encodeURIComponent(slug)}`,
    { cookieHeader },
  );
}

export function patchProductionNode(
  cookieHeader: string,
  nodeId: string,
  input: { status?: string; notes?: string | null },
): Promise<ApiResult<{ node: ProductionNode }>> {
  return request(`/api/production-nodes/${encodeURIComponent(nodeId)}`, {
    method: "PATCH",
    cookieHeader,
    body: JSON.stringify(input),
  });
}

export function openEditorSession(
  cookieHeader: string,
  nodeId: string,
): Promise<ApiResult<EditorSession>> {
  return request("/api/video-editor/sessions", {
    method: "POST",
    cookieHeader,
    body: JSON.stringify({ nodeId }),
  });
}

export function saveComposition(
  cookieHeader: string,
  videoId: string,
  composition: VideoComposition,
): Promise<ApiResult<{ composition: VideoComposition }>> {
  return request(
    `/api/video-editor/compositions/${encodeURIComponent(videoId)}`,
    {
      method: "PATCH",
      cookieHeader,
      body: JSON.stringify(composition),
    },
  );
}

export function fetchBoard(
  cookieHeader: string,
  slug: string,
): Promise<ApiResult<FullBoard>> {
  return request<FullBoard>(`/api/boards/${encodeURIComponent(slug)}`, {
    cookieHeader,
  });
}

export function createCard(
  cookieHeader: string,
  input: {
    title: string;
    description?: string;
    columnId: string;
    boardId: string;
    priority?: string;
  },
): Promise<ApiResult<{ card: KanbanCard }>> {
  return request("/api/cards", {
    method: "POST",
    cookieHeader,
    body: JSON.stringify(input),
  });
}

export function updateCard(
  cookieHeader: string,
  cardId: string,
  input: {
    title?: string;
    description?: string;
    priority?: string;
    columnId?: string;
  },
): Promise<ApiResult<{ card: KanbanCard }>> {
  return request(`/api/cards/${encodeURIComponent(cardId)}`, {
    method: "PATCH",
    cookieHeader,
    body: JSON.stringify(input),
  });
}

export function deleteCard(
  cookieHeader: string,
  cardId: string,
): Promise<ApiResult<{ success: boolean }>> {
  return request(`/api/cards/${encodeURIComponent(cardId)}`, {
    method: "DELETE",
    cookieHeader,
  });
}

export function moveCard(
  cookieHeader: string,
  input: { cardId: string; toColumnId: string; toPosition: number },
): Promise<ApiResult<{ success: boolean }>> {
  return request("/api/cards/move", {
    method: "POST",
    cookieHeader,
    body: JSON.stringify(input),
  });
}

export function fetchYoutubeChannels(
  cookieHeader: string,
): Promise<ApiResult<{ channels: YoutubeChannel[] }>> {
  return request("/api/youtube/channels", { cookieHeader });
}

export function createYoutubeChannel(
  cookieHeader: string,
  input: { name: string; handle?: string; notes?: string },
): Promise<ApiResult<{ channel: YoutubeChannel }>> {
  return request("/api/youtube/channels", {
    method: "POST",
    cookieHeader,
    body: JSON.stringify(input),
  });
}

export function fetchYoutubeVideos(
  cookieHeader: string,
  channelId: string,
): Promise<ApiResult<{ videos: YoutubeVideo[] }>> {
  return request(
    `/api/youtube/videos?channelId=${encodeURIComponent(channelId)}`,
    { cookieHeader },
  );
}

export function createYoutubeVideo(
  cookieHeader: string,
  input: { channelId: string; title: string; episode?: string },
): Promise<ApiResult<{ video: YoutubeVideo }>> {
  return request("/api/youtube/videos", {
    method: "POST",
    cookieHeader,
    body: JSON.stringify(input),
  });
}

export function fetchYoutubeVideo(
  cookieHeader: string,
  videoId: string,
): Promise<ApiResult<{ video: YoutubeVideo }>> {
  return request(`/api/youtube/videos/${encodeURIComponent(videoId)}`, {
    cookieHeader,
  });
}

export function publishYoutubeVideo(
  cookieHeader: string,
  videoId: string,
  dryRun: boolean,
): Promise<ApiResult<unknown>> {
  return request(`/api/youtube/videos/${encodeURIComponent(videoId)}/publish`, {
    method: "POST",
    cookieHeader,
    body: JSON.stringify({ dryRun }),
  });
}

export function deleteYoutubeVideo(
  cookieHeader: string,
  videoId: string,
): Promise<ApiResult<{ ok: boolean }>> {
  return request(`/api/youtube/videos/${encodeURIComponent(videoId)}`, {
    method: "DELETE",
    cookieHeader,
  });
}
