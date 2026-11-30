import { Suspense } from "react";

import { Shell } from "@/components/shell/shell";

// Os filtros vêm da query string (useSearchParams), então tudo abaixo
// renderiza no cliente dentro deste limite de Suspense.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="h-dvh bg-page" />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
