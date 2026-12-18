import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const report = request.nextUrl.searchParams.get("report");
  const hasCampaigns = request.nextUrl.searchParams.has("campaigns");
  const isManager = request.nextUrl.pathname.startsWith("/manager");
  const base = isManager ? "/manager" : "/admin";
  const url = request.nextUrl.clone();
  url.search = "";
  if (report) {
    url.pathname = base + "/prospects";
    url.searchParams.set("report", report);
  } else if (hasCampaigns) {
    url.pathname = base + "/campaigns";
  } else {
    url.pathname = base + "/overview";
  }
  return NextResponse.redirect(url, 307);
}

export const config = {
  matcher: ["/admin", "/manager"],
};
