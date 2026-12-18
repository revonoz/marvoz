import { Suspense } from "react";
import { DataVendorsModule } from "@/components/admin/DataVendorsModule";

export default function ManagerVendorsPage() {
  return (
    <Suspense fallback={<p>Loading data vendors…</p>}>
      <DataVendorsModule />
    </Suspense>
  );
}
