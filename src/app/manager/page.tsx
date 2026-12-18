import { redirect } from "next/navigation";

export default async function ManagerIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ report?: string; campaigns?: string }>;
}) {
  const params = await searchParams;
  if (params.report) {
    redirect("/manager/prospects?report=" + encodeURIComponent(params.report));
  }
  if (params.campaigns !== undefined) {
    redirect("/manager/campaigns");
  }
  redirect("/manager/overview");
}
