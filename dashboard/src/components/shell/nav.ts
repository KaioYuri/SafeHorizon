import { Activity, LayoutDashboard, Map, Table2, TrendingUp, Workflow, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Páginas que não usam os filtros do catálogo escondem o painel. */
  filtered: boolean;
}

export const NAV: NavItem[] = [
  { href: "/", label: "Visão geral", description: "Atividade sísmica no período e nas regiões selecionadas", icon: LayoutDashboard, filtered: true },
  { href: "/mapa", label: "Mapa", description: "Eventos mais fortes e densidade de ocorrência", icon: Map, filtered: true },
  { href: "/sismologia", label: "Sismologia", description: "Gutenberg–Richter, valor b e probabilidades de ocorrência", icon: Activity, filtered: true },
  { href: "/previsao", label: "Previsão", description: "Taxa mensal de choques principais M5+ no planeta", icon: TrendingUp, filtered: false },
  { href: "/eventos", label: "Eventos", description: "Catálogo completo com ordenação e exportação", icon: Table2, filtered: true },
  { href: "/pipeline", label: "Pipeline", description: "Saúde da ingestão, qualidade de dados e execuções", icon: Workflow, filtered: false },
];

export function currentNav(pathname: string): NavItem {
  return NAV.find((item) => item.href === pathname) ?? NAV[0]!;
}
