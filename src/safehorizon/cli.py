"""Interface de linha de comando: `safehorizon <comando>`."""

from __future__ import annotations

import argparse
import logging
import sys
from datetime import date

from . import __version__
from .settings import Settings


def _date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"data inválida '{value}' (use AAAA-MM-DD)") from exc


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="safehorizon",
        description="Pipeline de dados sísmicos da USGS: ingestão, qualidade, declustering e previsão.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    parser.add_argument("--database-url", help="padrão: variável SAFEHORIZON_DATABASE_URL")
    parser.add_argument("--run-label", help="identificador externo gravado em ops.pipeline_run")
    parser.add_argument("-v", "--verbose", action="store_true", help="logs detalhados")

    sub = parser.add_subparsers(dest="command", required=True, metavar="<comando>")
    sub.add_parser("migrate", help="aplica as migrações do warehouse")

    p = sub.add_parser("backfill", help="carga histórica, ano a ano")
    p.add_argument("--start", type=_date, help="data inicial (padrão: 1974-01-01)")
    p.add_argument("--end", type=_date, help="data final, inclusiva (padrão: hoje)")
    p.add_argument("--min-magnitude", type=float, help="padrão: 4.5")

    p = sub.add_parser("sync", help="carga incremental desde o último watermark")
    p.add_argument("--overlap-minutes", type=int, default=15)

    sub.add_parser("quality", help="executa as verificações de qualidade de dados")
    sub.add_parser("refresh", help="atualiza as materialized views do dashboard")
    sub.add_parser("update", help="sync + quality + refresh (rotina horária)")
    sub.add_parser("decluster", help="separa choques principais de réplicas (Gardner–Knopoff)")

    p = sub.add_parser("train", help="valida os modelos e publica a previsão mensal")
    p.add_argument("--min-magnitude", type=float, default=5.0)
    p.add_argument("--since", type=_date, default=date(1990, 1, 1))
    p.add_argument("--horizon", type=int, default=24, help="meses a prever")
    p.add_argument("--folds", type=int, default=5, help="dobras da validação cruzada")
    p.add_argument("--cv-horizon", type=int, default=12, help="meses previstos em cada dobra")
    p.add_argument("--level", type=float, default=0.9, help="nível do intervalo de previsão")
    p.add_argument("--all-events", action="store_true",
                   help="usa réplicas também (padrão: só choques principais)")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    log = logging.getLogger("safehorizon")

    import psycopg
    import requests

    from . import jobs  # importa pandas, statsmodels etc. só depois de validar os argumentos
    from .db import MigrationError
    from .forecasting import TrainingConfig
    from .quality import QualityCheckError
    from .usgs import SchemaDriftError

    try:
        settings = Settings.from_env(args.database_url)
        label = args.run_label
        match args.command:
            case "migrate":
                jobs.migrate(settings)
            case "backfill":
                jobs.migrate(settings)
                jobs.backfill(settings, args.start, args.end, args.min_magnitude, label)
                jobs.refresh(settings)
            case "sync":
                jobs.sync(settings, label, args.overlap_minutes)
            case "quality":
                jobs.check_quality(settings, label)
            case "refresh":
                jobs.refresh(settings)
            case "update":
                jobs.migrate(settings)
                jobs.sync(settings, label)
                jobs.refresh(settings)
                jobs.check_quality(settings, label)
            case "decluster":
                jobs.decluster(settings, label)
                jobs.refresh(settings)
            case "train":
                config = TrainingConfig(
                    min_magnitude=args.min_magnitude, since=args.since,
                    mainshocks_only=not args.all_events, horizon=args.horizon,
                    folds=args.folds, cv_horizon=args.cv_horizon, level=args.level,
                )
                jobs.train(settings, config, label)
    except (MigrationError, QualityCheckError, SchemaDriftError, RuntimeError, ValueError) as exc:
        log.error("%s", exc)
        return 1
    except psycopg.OperationalError as exc:
        log.error("Não foi possível falar com o banco: %s", exc)
        return 1
    except requests.RequestException as exc:
        log.error("Falha na API da USGS: %s", exc)
        return 1
    except KeyboardInterrupt:
        log.warning("Interrompido. Os anos já carregados ficam no banco.")
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
