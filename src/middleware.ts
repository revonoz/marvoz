import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const report = request.nextUrl.searchParams.get("report");
  const isManager = request.nextUrl.pathname.startsWith("/manager");
  const base = isManager ? "/manager" : "/admin";
  const url = request.nextUrl.clone();
  url.search = "";
  if (report) {
    url.pathname = base + "/prospects";
    url.searchParams.set("report", report);
  } else {
    url.pathname = base + "/campaigns";
  }
  return NextResponse.redirect(url, 307);
}

export const config = {
  matcher: ["/admin", "/manager"],
};
