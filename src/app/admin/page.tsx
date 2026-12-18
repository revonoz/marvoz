import { redirect } from "next/navigation";

export default async function AdminIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ report?: string; campaigns?: string }>;
}) {
  const params = await searchParams;
  if (params.report) {
    redirect("/admin/prospects?report=" + encodeURIComponent(params.report));
  }
  if (params.campaigns !== undefined) {
    redirect("/admin/campaigns");
  }
  redirect("/admin/overview");
}
