import { Suspense } from "react";
import { KnowledgeBase } from "@/components/admin/KnowledgeBase";

export default function ManagerHelpPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-[#DCD9CF] bg-white p-6 text-sm text-[#555E5B]">
          Loading Knowledge Base…
        </div>
      }
    >
      <KnowledgeBase />
    </Suspense>
  );
}
