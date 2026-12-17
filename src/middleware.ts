import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function localDevOrigin(origin: string | null): string | null {
  if (!origin || process.env.NODE_ENV === "production") return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:") return null;
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return null;
    return origin;
  } catch {
    return null;
  }
}

function withDevCors(request: NextRequest): NextResponse {
  const origin = localDevOrigin(request.headers.get("origin"));
  if (!origin) return NextResponse.next();
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    Vary: "Origin",
  };
  if (request.method === "OPTIONS") {
    return new NextResponse(null, { status: 204, headers });
  }
  const response = NextResponse.next();
  for (const [key, value] of Object.entries(headers)) {
    response.headers.set(key, value);
  }
  return response;
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    return withDevCors(request);
  }

  const sessionToken =
    request.cookies.get("better-auth.session_token")?.value ||
    request.cookies.get("__Secure-better-auth.session_token")?.value;

  if (!sessionToken) {
    const signInUrl = new URL("/sign-in", request.url);
    signInUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(signInUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/home",
    "/home/:path*",
    "/board/:path*",
    "/projects/:path*",
    "/dashboard/:path*",
    "/youtube/:path*",
    "/daisy/:path*",
    "/leads/:path*",
    "/analytics",
    "/analytics/:path*",
    "/content",
    "/content/:path*",
    "/cms",
    "/cms/:path*",
    "/financas",
    "/financas/:path*",
    "/api/:path*",
  ],
};
