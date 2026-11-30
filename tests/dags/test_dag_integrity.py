"""Garante que as DAGs carregam no Airflow e têm a forma esperada.

Só roda onde o Airflow está instalado (job `dags` do CI).
"""

import itertools
import sys
from pathlib import Path

import pytest

pytest.importorskip("airflow.sdk")

DAGS_DIR = Path(__file__).resolve().parents[2] / "airflow" / "dags"


@pytest.fixture(scope="module")
def dagbag():
    # O Airflow põe a pasta de DAGs no sys.path; aqui isso precisa ser feito à mão
    # para que `from common import ...` funcione.
    sys.path.insert(0, str(DAGS_DIR))
    from airflow.dag_processing.dagbag import DagBag

    # Exemplos desligados via AIRFLOW__CORE__LOAD_EXAMPLES=false (ver CI).
    return DagBag(dag_folder=str(DAGS_DIR))


def test_no_import_errors(dagbag):
    assert dagbag.import_errors == {}


def test_expected_dags(dagbag):
    assert set(dagbag.dag_ids) == {"usgs_ingest", "usgs_backfill", "seismic_modeling"}


@pytest.mark.parametrize(
    ("dag_id", "tasks"),
    [
        ("usgs_ingest", ["migrate", "sync", "refresh_marts", "quality_gate"]),
        (
            "usgs_backfill",
            ["migrate", "plan_years", "load_year", "summarize", "refresh_marts", "quality_gate"],
        ),
        ("seismic_modeling", ["decluster", "refresh_marts", "train"]),
    ],
)
def test_task_order(dagbag, dag_id, tasks):
    dag = dagbag.dags[dag_id]  # get_dag() consulta o banco de metadados no Airflow 3
    assert {t.task_id for t in dag.tasks} == set(tasks)
    for upstream, downstream in itertools.pairwise(tasks):
        assert downstream in dag.get_task(upstream).downstream_task_ids, (upstream, downstream)


def test_dags_are_safe_to_schedule(dagbag):
    for dag in dagbag.dags.values():
        assert not dag.catchup, dag.dag_id
        assert dag.max_active_runs == 1, dag.dag_id
        assert dag.tags, dag.dag_id
        assert all(t.retries is not None for t in dag.tasks), dag.dag_id
