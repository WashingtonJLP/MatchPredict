import { NextResponse, type NextRequest } from "next/server";

const authCookieName = "matchpredict_token";
const privateRoutes = [
  "/admin",
  "/dashboard",
  "/matches",
  "/participation",
  "/profile",
  "/predictions",
  "/rounds",
  "/statistics",
  "/transparency",
];
const publicAuthRoutes = ["/login", "/register"];
const socialPreviewCrawlerPattern =
  /facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|whatsapp|telegrambot|discordbot|googlebot|bingbot/i;

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const userAgent = request.headers.get("user-agent") ?? "";
  const token = request.cookies.get(authCookieName)?.value;
  const isPrivateRoute = privateRoutes.some((route) =>
    pathname.startsWith(route),
  );
  const isPublicAuthRoute = publicAuthRoutes.includes(pathname);

  if (isPrivateRoute && !token) {
    if (socialPreviewCrawlerPattern.test(userAgent)) {
      return noStore(NextResponse.rewrite(new URL("/", request.url)));
    }

    return noStore(NextResponse.redirect(new URL("/login", request.url)));
  }

  if (isPublicAuthRoute && token) {
    return noStore(NextResponse.redirect(new URL("/dashboard", request.url)));
  }

  return noStore(NextResponse.next());
}

function noStore(response: NextResponse) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/dashboard/:path*",
    "/matches/:path*",
    "/participation/:path*",
    "/profile/:path*",
    "/predictions/:path*",
    "/rounds/:path*",
    "/statistics/:path*",
    "/transparency/:path*",
    "/login",
    "/register",
  ],
};
