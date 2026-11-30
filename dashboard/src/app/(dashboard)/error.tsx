"use client";

import { AlertTriangle } from "lucide-react";

export default function DashboardError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="grid min-h-[50vh] place-items-center text-center" role="alert">
      <div>
        <AlertTriangle className="mx-auto text-critical" size={24} aria-hidden />
        <h2 className="mt-2 font-semibold">Algo deu errado nesta página</h2>
        <p className="mt-1 max-w-md text-sm text-muted">{error.message}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-4 rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-on-ink"
        >
          Tentar de novo
        </button>
      </div>
    </div>
  );
}
