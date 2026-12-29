import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_ASSETS = new Map<string, string>([
  ["index.html", "text/html; charset=utf-8"],
  ["style.css", "text/css; charset=utf-8"],
  ["admin.js", "application/javascript; charset=utf-8"],
  ["barcode.js", "application/javascript; charset=utf-8"],
  ["cat-offers-store.js", "application/javascript; charset=utf-8"],
  ["cat-offers-ui.js", "application/javascript; charset=utf-8"],
  ["config.js", "application/javascript; charset=utf-8"],
  ["crm-store.js", "application/javascript; charset=utf-8"],
  ["crm-ui.js", "application/javascript; charset=utf-8"],
  ["dashboard-store.js", "application/javascript; charset=utf-8"],
  ["dashboard-ui.js", "application/javascript; charset=utf-8"],
  ["emp-store.js", "application/javascript; charset=utf-8"],
  ["emp-ui.js", "application/javascript; charset=utf-8"],
  ["hr-store.js", "application/javascript; charset=utf-8"],
  ["hr-ui.js", "application/javascript; charset=utf-8"],
  ["online-orders-store.js", "application/javascript; charset=utf-8"],
  ["online-orders-ui.js", "application/javascript; charset=utf-8"],
  ["pos-print.js", "application/javascript; charset=utf-8"],
  ["pos-store.js", "application/javascript; charset=utf-8"],
  ["pos-ui.js", "application/javascript; charset=utf-8"],
  ["pp-store.js", "application/javascript; charset=utf-8"],
  ["pp-ui.js", "application/javascript; charset=utf-8"],
]);

const NOT_FOUND_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Cache-Control": "no-store",
};

const ADMIN_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cache-Control": "private, no-store, max-age=0",
};

function matchesSecret(candidate: string, expected: string): boolean {
  if (!expected || !/^[a-zA-Z0-9_-]{12,128}$/.test(expected)) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string; asset?: string[] }> },
) {
  const { slug, asset } = await context.params;
  const adminSlug = (process.env.ADMIN_ROUTE_SLUG || "").trim().replace(/^\/+|\/+$/g, "");

  if (!matchesSecret(slug || "", adminSlug)) {
    return new NextResponse("Not Found", { status: 404, headers: NOT_FOUND_HEADERS });
  }

  const segments = asset && asset.length > 0 ? asset : ["index.html"];
  if (segments.length !== 1) {
    return new NextResponse("Not Found", { status: 404, headers: NOT_FOUND_HEADERS });
  }

  const fileName = segments[0];
  const contentType = ALLOWED_ASSETS.get(fileName);
  if (!contentType) {
    return new NextResponse("Not Found", { status: 404, headers: NOT_FOUND_HEADERS });
  }

  const filePath = path.join(process.cwd(), "admin-app", fileName);
  try {
    let body = await readFile(filePath, "utf-8");
    if (fileName === "index.html") {
      body = body.replaceAll("__ADMIN_BASE__", `/${adminSlug}`);
    }
    return new NextResponse(body, {
      status: 200,
      headers: {
        ...ADMIN_HEADERS,
        "Content-Type": contentType,
      },
    });
  } catch {
    return new NextResponse("Not Found", { status: 404, headers: NOT_FOUND_HEADERS });
  }
}
