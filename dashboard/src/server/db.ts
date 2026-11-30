import postgres from "postgres";

declare global {
  var __safehorizonSql: postgres.Sql | undefined;
}

function create(): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL não definida");
  return postgres(url, {
    max: Number(process.env.DATABASE_POOL_SIZE ?? 5),
    idle_timeout: 20,
    connect_timeout: 10,
    // Statements não nomeados: compatível com PgBouncer/Neon pooler e faz o
    // planner ver os valores do filtro, o que deixa os índices entrarem.
    prepare: false,
    transform: postgres.camel,
    types: {
      bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: (v: string) => Number(v) },
      numeric: { to: 1700, from: [1700], serialize: (v: number) => String(v), parse: (v: string) => Number(v) },
      // Datas puras continuam como "AAAA-MM-DD", sem virar meia-noite em algum fuso.
      date: { to: 1082, from: [1082], serialize: (v: string) => v, parse: (v: string) => v },
    },
    connection: { application_name: "safehorizon-dashboard" },
  });
}

/** Cliente único por processo (sobrevive ao hot reload em desenvolvimento). */
export function sql(): postgres.Sql {
  globalThis.__safehorizonSql ??= create();
  return globalThis.__safehorizonSql;
}
