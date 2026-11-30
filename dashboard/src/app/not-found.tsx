import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6 text-center">
      <div>
        <p className="text-sm font-medium text-muted">404</p>
        <h1 className="mt-1 text-xl font-semibold">Página não encontrada</h1>
        <Link href="/" className="mt-4 inline-block text-sm font-medium underline underline-offset-4">
          Voltar para a visão geral
        </Link>
      </div>
    </main>
  );
}
