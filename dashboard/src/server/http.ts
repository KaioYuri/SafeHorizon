import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";

import { filtersSchema, parseFilters, type Filters } from "@/lib/filters";

export class BadRequest extends Error {}

export function readFilters(req: NextRequest): Filters {
  return filtersSchema.parse(parseFilters(req.nextUrl.searchParams));
}

export function readEnum<T extends string>(req: NextRequest, name: string, allowed: readonly T[], fallback: T): T {
  const value = req.nextUrl.searchParams.get(name);
  if (value === null) return fallback;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new BadRequest(`Parâmetro '${name}' inválido`);
  }
  return value as T;
}

export function readInt(req: NextRequest, name: string, fallback: number, min: number, max: number): number {
  const raw = req.nextUrl.searchParams.get(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new BadRequest(`Parâmetro '${name}' deve ser inteiro entre ${min} e ${max}`);
  }
  return value;
}

/**
 * Envolve um handler GET: serializa em JSON, define cache de CDN e traduz
 * erros de validação em 400. Os dados mudam no máximo de hora em hora.
 */
export function route<T>(load: (req: NextRequest) => Promise<T>, maxAge = 300) {
  return async function GET(req: NextRequest) {
    try {
      const data = await load(req);
      return NextResponse.json(data, {
        headers: { "Cache-Control": `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 12}` },
      });
    } catch (error) {
      if (error instanceof ZodError || error instanceof BadRequest) {
        const message = error instanceof ZodError ? error.issues.map((i) => i.message).join("; ") : error.message;
        return NextResponse.json({ error: message }, { status: 400 });
      }
      console.error(`[api] ${req.nextUrl.pathname}`, error);
      return NextResponse.json({ error: "Falha ao consultar o warehouse" }, { status: 500 });
    }
  };
}
