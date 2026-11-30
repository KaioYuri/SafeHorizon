ARG AIRFLOW_VERSION=3.3.2
FROM apache/airflow:${AIRFLOW_VERSION}-python3.12

ARG AIRFLOW_VERSION
WORKDIR /opt/safehorizon

COPY --chown=airflow:root pyproject.toml README.md LICENSE ./
COPY --chown=airflow:root src ./src
COPY --chown=airflow:root warehouse ./warehouse

# Fixar o apache-airflow na mesma versão da imagem impede que o pip o troque
# ao resolver as dependências do projeto.
RUN pip install --no-cache-dir "apache-airflow==${AIRFLOW_VERSION}" ".[prophet]"

ENV SAFEHORIZON_MIGRATIONS_DIR=/opt/safehorizon/warehouse/migrations
WORKDIR /opt/airflow
