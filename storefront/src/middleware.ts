import { NextRequest, NextResponse } from "next/server";

const PUBLIC_FILES = new Set(["/robots.txt", "/sitemap.xml", "/llms.txt", "/favicon.svg", "/site.webmanifest"]);

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/img/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/admin.html" ||
    PUBLIC_FILES.has(pathname)
  ) {
    return NextResponse.next();
  }

  const isArabic = pathname === "/ar" || pathname.startsWith("/ar/");
  const isEnglish = pathname === "/en" || pathname.startsWith("/en/");

  const reqHeaders = new Headers(req.headers);
  reqHeaders.set("x-lang", isArabic ? "ar" : "en");

  if (isArabic || isEnglish) {
    return NextResponse.next({ request: { headers: reqHeaders } });
  }

  // Internally rewrite clean unprefixed URLs (/, /shop, /product/...) to /en/... with HTTP 200
  const url = req.nextUrl.clone();
  url.pathname = pathname === "/" ? "/en" : `/en${pathname}`;
  return NextResponse.rewrite(url, { request: { headers: reqHeaders } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
