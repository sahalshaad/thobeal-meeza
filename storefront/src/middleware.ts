import { NextRequest, NextResponse } from "next/server";

const PUBLIC_FILES = new Set(["/robots.txt", "/sitemap.xml", "/llms.txt", "/favicon.svg", "/site.webmanifest"]);

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Never expose legacy /admin paths or the internal /gate handler directly.
  if (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/admin.html" ||
    pathname === "/gate" ||
    pathname.startsWith("/gate/")
  ) {
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "Cache-Control": "no-store",
      },
    });
  }

  // Secret admin console route configured solely via the ADMIN_ROUTE_SLUG env var.
  const adminSlug = (process.env.ADMIN_ROUTE_SLUG || "").trim().replace(/^\/+|\/+$/g, "");
  if (adminSlug && /^[a-zA-Z0-9_-]{12,128}$/.test(adminSlug)) {
    const prefix = `/${adminSlug}`;
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      const candidate = pathname.slice(1).split("/")[0] || "";
      if (safeEqual(candidate, adminSlug)) {
        const rest = pathname === prefix ? "index.html" : pathname.slice(prefix.length + 1) || "index.html";
        const url = req.nextUrl.clone();
        url.pathname = `/gate/${adminSlug}/${rest}`;
        return NextResponse.rewrite(url);
      }
    }
  }

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/img/") ||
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
