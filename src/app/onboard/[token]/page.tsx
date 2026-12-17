import Link from "next/link";
import { MarvozMark } from "@/components/MarvozLogo";
import { ClientOnboardingWizard } from "@/components/ClientOnboardingWizard";
import { BRAND } from "@/lib/brand";
import { recordOnboardingOpen } from "@/lib/sales/onboardingStore";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Client GTM Onboarding — Marvoz.ai",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function ClientOnboardingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const link = recordOnboardingOpen(token);

  if (!link) {
    return (
      <div className="min-h-screen bg-[#F5F4F0] px-6 py-20 text-[#181C1B]">
        <div className="apple-card mx-auto max-w-lg space-y-4 rounded-[24px] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#DCD9CF] bg-[#F5F4F0]">
            <MarvozMark className="h-8 w-8" />
          </div>
          <h1 className="text-xl font-bold text-[#181C1B]">
            This onboarding link is unavailable or has expired
          </h1>
          <p className="text-sm text-[#555E5B]">
            Contact your Marvoz advisor at{" "}
            <span className="font-semibold text-[#143D32]">
              {BRAND.SUPPORT_EMAIL}
            </span>{" "}
            for an updated onboarding link.
          </p>
          <div className="pt-2">
            <Link href="/" className="gtm-btn">
              Visit Marvoz.ai
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ClientOnboardingWizard
      token={token}
      initial={{
        clientName: link.clientName,
        status: link.status,
        currentStep: link.currentStep,
        submittedAt: link.submittedAt,
        answers: link.answers,
      }}
    />
  );
}
