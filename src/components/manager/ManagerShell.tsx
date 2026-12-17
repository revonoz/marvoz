"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  ClipboardList,
  FileSearch,
  KeyRound,
  LogOut,
  ShieldCheck,
  Target,
  Users,
  type LucideIcon,
} from "lucide-react";
import { AdminSessionContext } from "@/components/admin/AdminShell";
import { MarvozMark } from "@/components/MarvozLogo";

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

type NavGroup = {
  title: string;
  items: NavItem[];
};

const managerNavGroups: NavGroup[] = [
  {
    title: "GTM Operations",
    items: [
      { label: "Client campaigns", href: "/manager/campaigns", icon: Target },
      {
        label: "Client onboarding",
        href: "/manager/onboarding",
        icon: ClipboardList,
      },
      { label: "Prospects", href: "/manager/prospects", icon: Building2 },
      { label: "Enquiries", href: "/manager/enquiries", icon: Users },
    ],
  },
  {
    title: "Portal & Audits",
    items: [
      { label: "Company reports", href: "/manager/reports", icon: FileSearch },
      { label: "Invite codes", href: "/manager/invites", icon: KeyRound },
    ],
  },
];

const allNavItems = managerNavGroups.flatMap((g) => g.items);

export function ManagerShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/manager";
  const [checked, setChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [managerLabel, setManagerLabel] = useState<string | null>(null);
  const [codePreview, setCodePreview] = useState<string | null>(null);
  const [managerCode, setManagerCode] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/manager/auth", { cache: "no-store" })
      .then((r) => r.json())
      .then(
        (d: {
          authenticated?: boolean;
          label?: string | null;
          codePreview?: string | null;
        }) => {
          if (!active) return;
          setAuthenticated(!!d.authenticated);
          setManagerLabel(d.label || null);
          setCodePreview(d.codePreview || null);
        },
      )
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
    setManagerLabel(null);
    setCodePreview(null);
    setAuthError("Your manager session expired or was revoked. Sign in again.");
  }, []);

  const sessionValue = useMemo(
    () => ({
      role: "manager" as const,
      basePath: "/manager" as const,
      managerLabel,
      expireSession,
    }),
    [managerLabel, expireSession],
  );

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setSignOutError("");
    setAuthLoading(true);
    try {
      const res = await fetch("/api/manager/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: managerCode }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        label?: string | null;
        codePreview?: string | null;
        error?: string;
      };
      if (!res.ok || !data.authenticated) {
        setAuthError(data.error || "Invalid manager code.");
        return;
      }
      setAuthenticated(true);
      setManagerLabel(data.label || null);
      setCodePreview(data.codePreview || null);
      setManagerCode("");
    } catch {
      setAuthError("Could not reach manager authentication endpoint.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    setSignOutError("");
    try {
      const res = await fetch("/api/manager/auth", { method: "DELETE" });
      if (!res.ok) throw Error();
      setAuthenticated(false);
      setManagerLabel(null);
      setCodePreview(null);
      setAuthError("");
    } catch {
      setSignOutError(
        "Sign out failed. Please retry before leaving this device.",
      );
    }
  }

  const activeItem = allNavItems.find(
    (item) => pathname === item.href || pathname.startsWith(item.href + "/"),
  );

  return (
    <AdminSessionContext.Provider value={sessionValue}>
      <div className="min-h-screen bg-[#F5F4F0] text-[#181C1B]">
        <header className="no-print apple-chrome sticky top-0 z-30">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
            <Link href="/manager/campaigns" className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#181C1B]/10 bg-white/90 shadow-xs">
                <MarvozMark className="h-7 w-7" />
              </div>
              <div>
                <div className="text-sm font-bold text-[#181C1B]">
                  Marvoz.ai — Manager
                </div>
                <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#6E9B87]">
                  {activeItem?.label ?? "Manager Dashboard"}
                </div>
              </div>
            </Link>
            <div className="flex items-center gap-2.5">
              {authenticated && managerLabel && (
                <span className="hidden items-center gap-1.5 rounded-full border border-[#6E9B87]/35 bg-[#6E9B87]/10 px-3 py-1 text-[11px] font-medium text-[#143D32] sm:inline-flex">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#143D32]" />
                  <span>{managerLabel}</span>
                  {codePreview && (
                    <span className="font-mono text-[10px] opacity-75">
                      · {codePreview}
                    </span>
                  )}
                </span>
              )}
              <Link
                href="/"
                className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#181C1B] hover:border-[#6E9B87]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Client Portal
              </Link>
              {authenticated && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="apple-press inline-flex items-center gap-1.5 rounded-full border border-[#181C1B]/10 bg-white/90 px-3.5 py-1.5 text-xs font-medium text-[#555E5B] hover:border-[#6E9B87] hover:text-[#181C1B]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              )}
            </div>
          </div>
        </header>

        {!checked ? (
          <main className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6">
            <div className="apple-card mx-auto max-w-md rounded-[20px] p-8 text-center text-sm text-[#555E5B]">
              Checking manager session...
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
                    Manager Access
                  </h1>
                  <p className="text-xs text-[#555E5B]">
                    Enter the manager access code generated by your Admin.
                  </p>
                </div>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="manager-code"
                    className="mb-1.5 block font-mono text-[11px] font-medium uppercase tracking-wider text-[#555E5B]"
                  >
                    Manager code
                  </label>
                  <input
                    id="manager-code"
                    type="password"
                    value={managerCode}
                    onChange={(e) => setManagerCode(e.target.value)}
                    placeholder="MGR-XXXX-XXXX-XXXX"
                    required
                    className="w-full rounded-xl border border-[#DCD9CF] bg-[#F5F4F0]/50 px-4 py-2.5 font-mono text-sm uppercase tracking-wider text-[#181C1B] placeholder:normal-case placeholder:text-[#555E5B]/50 focus:border-[#143D32] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#143D32]/15"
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
                  {authLoading ? "Verifying..." : "Enter Manager Dashboard"}
                </button>
              </form>

              <div className="mt-5 border-t border-[#DCD9CF] pt-4 text-center text-xs text-[#555E5B]">
                System administrator?{" "}
                <Link
                  href="/admin"
                  className="font-semibold text-[#143D32] underline underline-offset-2"
                >
                  Open Admin Dashboard
                </Link>
              </div>
            </div>
          </main>
        ) : (
          <div className="mx-auto max-w-7xl px-4 pt-6 pb-16 sm:px-6 lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:items-start lg:gap-7">
            <aside className="no-print mb-6 lg:sticky lg:top-20 lg:mb-0">
              <nav
                aria-label="Manager navigation"
                className="space-y-4 rounded-2xl border border-[#DCD9CF] bg-white p-3 shadow-xs"
              >
                {managerNavGroups.map((group) => (
                  <div key={group.title}>
                    <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#555E5B]">
                      {group.title}
                    </div>
                    <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active =
                          pathname === item.href ||
                          pathname.startsWith(item.href + "/");
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                              active
                                ? "bg-[#143D32] font-semibold text-white"
                                : "font-medium text-[#181C1B]/85 hover:bg-[#F5F4F0] hover:text-[#143D32]"
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>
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
