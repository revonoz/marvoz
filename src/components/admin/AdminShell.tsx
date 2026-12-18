"use client";

import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, LogOut } from "lucide-react";
import { MarvozMark } from "@/components/MarvozLogo";
import {
  StaffActiveSubtitle,
  StaffNavigationSidebar,
} from "@/components/admin/staffNav";

export type AdminSessionContextValue = {
  role: "admin" | "manager";
  basePath: "/admin" | "/manager";
  managerLabel?: string | null;
  growthLabId?: string | null;
  setGrowthLabId?: (id: string | null) => void;
  expireSession: () => void;
};

export const AdminSessionContext = createContext<AdminSessionContextValue>({
  role: "admin",
  basePath: "/admin",
  managerLabel: null,
  growthLabId: null,
  setGrowthLabId: undefined,
  expireSession: () => {},
});

export class AdminUnauthorizedError extends Error {
  constructor() {
    super("Admin session expired.");
  }
}

export async function adminFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(input, { cache: "no-store", ...init });
  if (res.status === 401) throw new AdminUnauthorizedError();
  return res;
}

export function useAdminSession() {
  return useContext(AdminSessionContext);
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const [checked, setChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [growthLabId, setGrowthLabId] = useState<string | null>(null);
  const [adminCode, setAdminCode] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/admin/auth", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { authenticated?: boolean }) => {
        if (active) setAuthenticated(!!d.authenticated);
      })
      .catch(() => {
        if (active)
          setAuthError("Could not check your session. Please sign in again.");
      })
      .finally(() => {
        if (active) setChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const expireSession = useCallback(() => {
    setAuthenticated(false);
    setGrowthLabId(null);
    setAuthError("Your session expired. Sign in again.");
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    const controller = new AbortController();
    fetch("/api/admin/gtm", { cache: "no-store", signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { growthLabId?: unknown } | null) => {
        if (controller.signal.aborted || !data) return;
        setGrowthLabId(
          typeof data.growthLabId === "string" && data.growthLabId
            ? data.growthLabId
            : null,
        );
      })
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, [authenticated]);

  const sessionValue = useMemo(
    () => ({
      role: "admin" as const,
      basePath: "/admin" as const,
      managerLabel: null,
      growthLabId,
      setGrowthLabId,
      expireSession,
    }),
    [growthLabId, expireSession],
  );

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setSignOutError("");
    setAuthLoading(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: adminCode }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        setAuthError(data.error || "Invalid admin code.");
        return;
      }
      setAuthenticated(true);
      setAdminCode("");
    } catch {
      setAuthError("Could not reach admin authentication endpoint.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    setSignOutError("");
    try {
      const res = await fetch("/api/admin/auth", { method: "DELETE" });
      if (!res.ok) throw Error();
      setAuthenticated(false);
      setAuthError("");
    } catch {
      setSignOutError(
        "Sign out failed. Please retry before leaving this device.",
      );
    }
  }

  return (
    <AdminSessionContext.Provider value={sessionValue}>
      <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
        <header className="no-print apple-chrome sticky top-0 z-30">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-6">
            <Link
              href="/admin/overview"
              className="flex min-w-0 items-center gap-3"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#181C1B]/10 bg-white/90 shadow-xs">
                <MarvozMark className="h-7 w-7" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-[#181C1B]">
                  Marvoz.ai — Admin
                </div>
                <div className="truncate font-mono text-[10px] uppercase tracking-[0.14em] text-[#6E9B87]">
                  <Suspense fallback="Admin Dashboard">
                    <StaffActiveSubtitle
                      role="admin"
                      basePath="/admin"
                      hasLabAccess={true}
                      growthLabId={growthLabId}
                      fallback="Admin Dashboard"
                    />
                  </Suspense>
                </div>
              </div>
            </Link>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                href="/portal"
                className="apple-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#181C1B]/10 bg-white/90 px-3 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87] sm:px-3.5"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                Client Portal
              </Link>
              {authenticated && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="apple-press inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#181C1B]/10 bg-white/90 px-3 py-1.5 text-xs font-medium text-[#555E5B] hover:border-[#6E9B87] hover:text-[#181C1B] sm:px-3.5"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  Sign Out
                </button>
              )}
            </div>
          </div>
        </header>

        {!checked ? (
          <main className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6">
            <div className="apple-card mx-auto max-w-md rounded-[20px] p-8 text-center text-sm text-[#555E5B]">
              Checking admin session...
            </div>
          </main>
        ) : !authenticated ? (
          <main className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6">
            <div className="apple-card mx-auto mt-10 max-w-md rounded-[22px] p-8">
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]">
                  <MarvozMark className="h-7 w-7" />
                </div>
                <div>
                  <h1 className="text-base font-bold text-[#181C1B]">
                    Admin Access Only
                  </h1>
                  <p className="text-xs text-[#555E5B]">
                    Enter your assigned admin code.
                  </p>
                </div>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="admin-code"
                    className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider text-[#555E5B]"
                  >
                    Admin code
                  </label>
                  <input
                    id="admin-code"
                    type="password"
                    value={adminCode}
                    onChange={(e) => setAdminCode(e.target.value)}
                    placeholder="private code"
                    required
                    className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 px-4 py-2.5 font-mono text-sm tracking-wider text-[#181C1B] placeholder:text-[#555E5B]/50 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
                  />
                </div>

                {authError && (
                  <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="apple-press w-full rounded-full bg-[#143D32] px-4 py-3 text-sm font-semibold text-[#F5F4F0] hover:bg-[#0F2E26] disabled:opacity-60"
                >
                  {authLoading ? "Verifying..." : "Enter Admin Dashboard"}
                </button>
              </form>

              <div className="mt-5 border-t border-[#DCD9CF] pt-4 text-center text-xs text-[#555E5B]">
                Have a manager access code?{" "}
                <Link
                  href="/manager/campaigns"
                  className="font-semibold text-[#143D32] underline underline-offset-2"
                >
                  Open Manager Dashboard
                </Link>
              </div>
            </div>
          </main>
        ) : (
          <div className="mx-auto max-w-7xl px-4 pt-6 pb-16 sm:px-6 lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:items-start lg:gap-7">
            <aside className="no-print mb-6 lg:sticky lg:top-20 lg:mb-0">
              <Suspense
                fallback={
                  <div className="rounded-2xl border border-[#DCD9CF] bg-white p-3 text-xs text-[#555E5B]">
                    Loading navigation…
                  </div>
                }
              >
                <StaffNavigationSidebar
                  role="admin"
                  basePath="/admin"
                  hasLabAccess={true}
                  growthLabId={growthLabId}
                  navLabel="Admin navigation"
                />
              </Suspense>
            </aside>
            <main className="sales min-w-0">
              {signOutError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                >
                  {signOutError}
                </div>
              )}
              {children}
            </main>
          </div>
        )}
      </div>
    </AdminSessionContext.Provider>
  );
}
