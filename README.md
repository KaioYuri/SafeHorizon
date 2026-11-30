<div align="center">

# SafeHorizon

**Plataforma de dados sísmicos: ingestão contínua do catálogo global da USGS, warehouse em PostgreSQL, orquestração com Airflow, modelos de previsão validados e um dashboard analítico em Next.js.**

[![CI](https://github.com/KaioYuri/SafeHorizon/actions/workflows/ci.yml/badge.svg)](https://github.com/KaioYuri/SafeHorizon/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1)
![Airflow](https://img.shields.io/badge/Airflow-3.3-017CEE)
![Next.js](https://img.shields.io/badge/Next.js-16-000000)
![License](https://img.shields.io/badge/licença-MIT-green)

![Visão geral do dashboard](docs/img/visao-geral.png)

</div>

São cerca de 290 mil terremotos M4.5+ registrados desde 1974. O pipeline busca a cada hora o que a USGS publicou ou revisou, carrega tudo num warehouse modelado em camadas, separa choques principais de réplicas, testa quatro modelos de previsão contra um baseline e entrega o resultado num dashboard com filtros cruzados, no estilo de uma ferramenta de BI.

> **Terremotos individuais não são previsíveis.** Nenhum método científico diz quando, onde e com que magnitude o próximo vai acontecer ([USGS](https://www.usgs.gov/faqs/can-you-predict-earthquakes)). Aqui o assunto são **taxas e probabilidades**: quantos eventos M6+ por ano, qual a chance de pelo menos um M8+ em 10 anos, quantos choques principais esperar no próximo mês.

## Sumário

- [Arquitetura](#arquitetura)
- [Dashboard](#dashboard)
- [Como rodar](#como-rodar)
- [Deploy gratuito](#deploy-gratuito)
- [Warehouse](#warehouse)
- [Orquestração](#orquestração)
- [Modelagem e resultados](#modelagem-e-resultados)
- [Qualidade e testes](#qualidade-e-testes)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Limitações](#limitações)

## Arquitetura

```mermaid
flowchart LR
    USGS[(API FDSN<br/>USGS)] -->|CSV, janelas ≤ 20 mil eventos| EXTRACT

    subgraph Airflow["Airflow 3 · LocalExecutor"]
        EXTRACT[usgs_ingest<br/>horária] 
        BACKFILL[usgs_backfill<br/>1 task por ano]
        MODEL[seismic_modeling<br/>semanal]
    end

    subgraph PG["PostgreSQL 17"]
        RAW[raw<br/>texto, como veio] -->|merge idempotente| CORE[core<br/>catálogo tipado]
        CORE --> MART[mart<br/>funções analíticas]
        CORE --> ML[ml<br/>execuções, backtest, previsão]
        OPS[ops<br/>runs, watermark, qualidade]
    end

    EXTRACT -->|COPY| RAW
    BACKFILL -->|COPY| RAW
    MODEL -->|declustering + treino| ML
    MART --> API[Next.js<br/>route handlers]
    ML --> API
    OPS --> API
    API --> UI[Dashboard]
```

O padrão é **ELT**: o Python só transporta bytes e controla transações. Tipagem, deduplicação, normalização de regiões e upsert acontecem no banco, em SQL versionado.

| Camada | Tecnologia | Papel |
|---|---|---|
| Ingestão | Python, `requests`, `COPY` do psycopg 3 | Coleta paginada e incremental, com contrato de schema e retentativas |
| Warehouse | PostgreSQL 17 | Camadas `raw` → `core` → `mart`, mais `ml` e `ops`; migrações próprias no estilo Flyway |
| Orquestração | Apache Airflow 3.3 (TaskFlow, Assets, dynamic task mapping) | Sync horário, backfill paralelo, modelagem semanal |
| Ciência | NumPy, SciPy, statsmodels, scikit-learn, Prophet | Gutenberg–Richter, declustering, validação cruzada temporal |
| Dashboard | Next.js 16, React 19, ECharts, MapLibre GL, TanStack Query, Tailwind 4 | BI com filtro cruzado, drill-down, mapa e exportação |
| Infra | Docker Compose, GitHub Actions | Ambiente completo local e CI com Postgres e Airflow reais |

## Dashboard

Seis páginas que compartilham o mesmo painel de filtros (período, magnitude, profundidade, regiões, só choques principais, só revisados). Os filtros ficam na URL, então qualquer recorte vira um link.

- **Filtro cruzado**: clicar numa barra de região, numa faixa de profundidade ou numa célula do calendário filtra todo o relatório.
- **Drill-down**: um clique num ano mostra os meses daquele ano; a granularidade (dia, semana, mês, trimestre, ano) se ajusta ao período.
- **Comparação temporal**: os KPIs mostram a variação contra o período anterior de mesma duração.
- **Modo foco e tabela**: cada visual abre em tela cheia e tem uma versão em tabela.
- **Tema claro e escuro**, com paletas validadas para daltonismo.

| Filtro cruzado: Chile, 2010, M5+ | Mapa M6+ |
|---|---|
| ![Sequência de Maule 2010](docs/img/filtro-cruzado.png) | ![Mapa](docs/img/mapa.png) |

| Sismologia | Previsão |
|---|---|
| ![Gutenberg–Richter](docs/img/sismologia.png) | ![Previsão](docs/img/previsao.png) |

O dashboard conecta com um usuário **somente leitura** (`safehorizon_reader`, transação read-only e `statement_timeout`) e chama apenas as funções do schema `mart`. As respostas saem com `Cache-Control` para CDN, porque os dados mudam no máximo de hora em hora.

## Como rodar

### Docker (tudo de uma vez)

Requer Docker com Compose v2 e cerca de 4 GB de memória livre.

```bash
git clone https://github.com/KaioYuri/SafeHorizon.git
cd SafeHorizon
cp .env.example .env          # troque as senhas
docker compose up -d --build
```

| Serviço | Endereço |
|---|---|
| Dashboard | http://localhost:3000 |
| Airflow | http://localhost:8080 |
| PostgreSQL | `localhost:5432` (usuários `safehorizon`, `dashboard`, `airflow`) |

As DAGs começam pausadas. Para popular o warehouse, ative e dispare `usgs_backfill` na interface do Airflow (1974 até hoje leva poucos minutos) e depois `seismic_modeling`. Pelo terminal, sem o Airflow:

```bash
make backfill   # carga histórica
make model      # declustering + treino
```

### Desenvolvimento local

```bash
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -e ".[dev,prophet]"

export SAFEHORIZON_DATABASE_URL=postgresql://safehorizon:senha@localhost:5432/safehorizon
safehorizon backfill --start 2015-01-01   # recorte menor para começar
safehorizon decluster
safehorizon train

cd dashboard
cp .env.example .env.local                # DATABASE_URL do usuário de leitura
npm install && npm run dev
```

Comandos da CLI:

| Comando | O que faz |
|---|---|
| `safehorizon migrate` | Aplica as migrações pendentes |
| `safehorizon backfill [--start --end --min-magnitude]` | Carga histórica ano a ano (cada ano é uma transação) |
| `safehorizon sync` | Carga incremental desde o último watermark |
| `safehorizon update` | `migrate` + `sync` + refresh das views + qualidade |
| `safehorizon quality` | Roda as verificações de qualidade |
| `safehorizon decluster` | Recalcula choques principais e réplicas |
| `safehorizon train [--min-magnitude --since --horizon --folds]` | Validação cruzada e publicação da previsão |

## Deploy gratuito

Manter o Airflow ligado 24 horas custa dinheiro; para a demonstração pública, as mesmas rotinas rodam pelo GitHub Actions, que chama a mesma CLI.

1. **Banco**: crie um projeto no [Neon](https://neon.tech) (o catálogo M4.5+ ocupa cerca de 300 MB, dentro do plano gratuito).
2. **Usuário do dashboard**: no SQL Editor do Neon, depois da primeira migração:
   ```sql
   CREATE ROLE dashboard LOGIN PASSWORD 'uma-senha-forte' IN ROLE safehorizon_reader;
   ALTER ROLE dashboard SET statement_timeout = '15s';
   ALTER ROLE dashboard SET default_transaction_read_only = on;
   ```
3. **Pipeline**: no GitHub, crie o secret `SAFEHORIZON_DATABASE_URL` (usuário dono) e a variável `PIPELINE_ENABLED=true`. Rode o workflow *Pipeline agendado* uma vez com `backfill`, depois com `model`. A partir daí ele faz o sync de hora em hora e o treino toda segunda.
4. **Dashboard**: importe o repositório na [Vercel](https://vercel.com) com *Root Directory* = `dashboard` e a variável `DATABASE_URL` apontando para a connection string **pooled** do usuário `dashboard`.

Toda execução, do Airflow, do Actions ou da CLI, aparece na página **Pipeline** do dashboard com a origem identificada.

## Warehouse

As migrações ficam em [`warehouse/migrations`](warehouse/migrations): versionadas (`V###__*.sql`) aplicadas uma única vez, e repetíveis (`R__*.sql`) reaplicadas quando o conteúdo muda. O migrador ([`db.py`](src/safehorizon/db.py)) guarda o checksum de cada script, recusa editar uma migração já aplicada e serializa execuções concorrentes com advisory lock.

**Ingestão idempotente.** Cada janela consultada na API vira um lote em `raw.usgs_event`, carregado com `COPY` e guardado como texto. O merge ([`V005__merge.sql`](warehouse/migrations/V005__merge.sql)):

- tipa com conversões tolerantes e registra o motivo de cada linha rejeitada;
- mantém só a versão mais recente de cada evento (`DISTINCT ON ... ORDER BY updated DESC`);
- faz upsert com `ON CONFLICT ... DO UPDATE ... WHERE updated_at < EXCLUDED.updated_at`, separando inserções de atualizações por `xmax = 0`;
- remove eventos que a USGS reclassificou (por exemplo, terremoto que virou explosão de pedreira);
- invalida o declustering do evento se origem ou magnitude mudaram;
- cria regiões em ordem fixa, o que evita deadlock quando o Airflow carrega vários anos em paralelo.

**Camada analítica.** Todas as consultas do dashboard são funções SQL que recebem o mesmo filtro em `jsonb` ([`R__mart_functions.sql`](warehouse/migrations/R__mart_functions.sql)). A base delas, `mart.filtered_events`, é uma função `LANGUAGE sql STABLE` de um único `SELECT`, e o planner a expande inline: os filtros chegam aos índices de `core.earthquake` como se a consulta tivesse sido escrita à mão (há um teste que verifica o plano). Um filtro malformado devolve zero linhas em vez do catálogo inteiro. Alguns destaques:

- Gutenberg–Richter por máxima verossimilhança (Aki–Utsu) com Mc por `mode() WITHIN GROUP`, e erro padrão de Shi & Bolt;
- probabilidades de Poisson por limiar de magnitude, com taxa anual pela janela efetiva do filtro;
- séries temporais com períodos vazios preenchidos por `generate_series`, média móvel e variação por `lag()`;
- ranking de regiões com `rank()` e participação na energia liberada;
- paginação com ordenação dinâmica em PL/pgSQL usando lista fechada de colunas (`format()` + `EXECUTE ... USING`).

Com o catálogo completo (291.597 eventos), as funções respondem entre 10 e 800 ms sem filtro (o valor b por ano é a mais pesada) e bem menos com filtros que usam índice.

## Orquestração

Três DAGs em [`airflow/dags`](airflow/dags), escritas com o SDK do Airflow 3. A lógica fica no pacote Python, as DAGs só a encadeiam:

| DAG | Agenda | Fluxo |
|---|---|---|
| `usgs_ingest` | a cada hora | `migrate` → `sync` → `refresh_marts` → `quality_gate` |
| `usgs_backfill` | manual, com parâmetros | `migrate` → `plan_years` → `load_year` ×N (mapeamento dinâmico, 3 em paralelo) → `summarize` → `refresh_marts` → `quality_gate` |
| `seismic_modeling` | segunda, 04:00 UTC | `decluster` → `refresh_marts` → `train` |

As tabelas `core.earthquake` e `ml.forecast` são declaradas como **Assets**, o que dá linhagem na interface do Airflow. O sync usa um watermark sobre o campo `updated` da USGS com 15 minutos de sobreposição; o merge descarta o que já está na versão mais recente, então reexecutar nunca duplica nada.

## Modelagem e resultados

### Declustering

Réplicas violam a independência que a estatística de Poisson e os modelos de contagem pressupõem. O [Gardner & Knopoff (1974)](src/safehorizon/decluster.py) agrupa, a partir do maior evento, tudo o que cai na janela de tempo T(M) e de distância L(M). A implementação particiona o globo em faixas de latitude mais largas que a maior janela, o que reduz cada busca a três faixas; o resultado é conferido contra uma versão força bruta nos testes. No catálogo completo: **98.387 choques principais de 291.597 eventos (33,7%)**, em 4 a 12 segundos.

### Previsão da taxa mensal

Série: choques principais M5+ por mês, no planeta, desde 1990. Quatro modelos disputam numa **validação cruzada com origem móvel** (5 dobras de 12 meses; cada dobra treina só com o passado):

| Modelo | Ideia |
|---|---|
| Climatologia | média dos últimos 60 meses, intervalo binomial negativo (baseline) |
| ETS amortecido | suavização exponencial com tendência amortecida, em log1p |
| Gradient boosting | defasagens e médias móveis, perda absoluta para a mediana e perda quantílica para o intervalo |
| Prophet | tendência por partes, sem sazonalidade |

Métricas: MAE (critério do campeão), RMSE, MASE, cobertura do intervalo de 90% e interval score (Gneiting & Raftery, 2007). Tudo vai para o schema `ml`: execução, placar, previsões de cada dobra e previsão final de todos os modelos.

Resultado com os dados de novembro de 2026:

| Modelo | MAE | MASE | Cobertura (nominal 90%) |
|---|---|---|---|
| **Climatologia** | **8,22** | 0,911 | 90% |
| Gradient boosting | 8,43 | 0,934 | 65% |
| ETS amortecido | 8,48 | 0,940 | 93% |

**O baseline venceu, e esse é o resultado esperado.** Depois do declustering, a taxa global de choques principais se comporta praticamente como um processo de Poisson estacionário, e não há sinal que um modelo mais sofisticado consiga extrair. A validação também mostra que o gradient boosting erra quase tanto quanto os outros, mas tem um intervalo mal calibrado: só 65% dos meses reais caíram dentro do intervalo que deveria cobrir 90%. Sem um placar honesto, esse modelo pareceria tão bom quanto os demais.

### Estatística sismológica

No catálogo inteiro, a magnitude de completude é **Mc = 4,7** e o valor **b = 1,07 ± 0,002**, perto do b ≈ 1 típico de regiões tectônicas. A página de sismologia recalcula tudo para qualquer recorte de filtros e mostra a evolução anual do valor b.

## Qualidade e testes

**Qualidade de dados** ([`V007__quality.sql`](warehouse/migrations/V007__quality.sql)), executada ao fim de cada carga e registrada em `ops.quality_result`:

| Verificação | Severidade |
|---|---|
| Catálogo não vazio, nenhum evento no futuro, rejeição < 1% nas últimas 24 h | erro (falha o pipeline) |
| Atualização < 24 h, meses sem eventos, região desconhecida, profundidade ausente, eventos antigos sem revisão, z-score do volume diário | alerta |

O loader também valida o **contrato de schema** do CSV da USGS: coluna nova, removida ou reordenada interrompe a carga com uma mensagem clara, em vez de corromper dados num `COPY` posicional.

**Testes** (`pytest`, 70 casos):

- unidade: cliente da API, planejamento de janelas, declustering (contra força bruta), modelos e métricas;
- integração com PostgreSQL real: migrações, merge (versões antigas, duplicatas, reclassificação, rejeições), watermark, todas as funções `mart`, valor b em SQL comparado com a implementação de referência em NumPy, verificações de qualidade, persistência do treino;
- DAGs: carregadas pelo `DagBag` do Airflow 3.3.2, com checagem de dependências e configuração.

O CI roda tudo isso, além de lint e build do dashboard e do build das imagens Docker.

```bash
SAFEHORIZON_TEST_DATABASE_URL=postgresql://... pytest
ruff check src tests airflow
cd dashboard && npm run lint && npm run typecheck && npm run build
```

## Estrutura do repositório

```
SafeHorizon/
├── airflow/
│   ├── Dockerfile               # imagem do Airflow com o pacote instalado
│   └── dags/                    # usgs_ingest, usgs_backfill, seismic_modeling
├── dashboard/                   # Next.js 16
│   └── src/
│       ├── app/                 # páginas e route handlers da API
│       ├── components/          # shell, painéis, gráficos, mapa
│       ├── lib/                 # filtros (URL <-> jsonb), formatação, contratos
│       └── server/              # conexão e consultas tipadas
├── docker/postgres/init.sh      # bancos e papéis com privilégio mínimo
├── src/safehorizon/
│   ├── usgs.py                  # cliente da API FDSN e contrato do CSV
│   ├── ingest.py                # COPY para raw, merge, sync com watermark
│   ├── db.py                    # conexão e migrador
│   ├── quality.py               # verificações de qualidade
│   ├── decluster.py             # Gardner–Knopoff
│   ├── forecasting/             # modelos, validação cruzada, treino
│   ├── analysis.py              # implementação de referência da estatística
│   ├── jobs.py                  # pontos de entrada da CLI e das DAGs
│   └── cli.py
├── tests/                       # unidade, integração e DAGs
├── warehouse/migrations/        # SQL versionado
└── docker-compose.yml
```

## Limitações

- **Catálogo heterogêneo.** A rede global de sismógrafos melhorou muito desde 1974; há mais eventos pequenos registrados nos anos recentes sem que a Terra tenha ficado mais ativa. Por isso o modelo usa M5+ a partir de 1990 e o Mc é estimado por recorte.
- **Escalas de magnitude misturadas.** O catálogo combina `mb`, `Mw`, `ML` e outras. Um estudo rigoroso converteria tudo para Mw.
- **Gardner–Knopoff é uma aproximação.** Janelas fixas tendem a agrupar demais em zonas muito ativas. Métodos como Reasenberg ou ETAS tratam melhor a sismicidade desencadeada.
- **Probabilidade global versus local.** No planeta inteiro, a chance de um M7+ em um ano é praticamente 100%. Para risco local, filtre por região.
- **Regiões por texto.** A região vem do campo `place` da USGS, com normalização por regras. Regiões de Flinn–Engdahl ou polígonos dariam uma divisão mais precisa.

## Referências

- Gutenberg, B. & Richter, C. F. (1944). *Frequency of earthquakes in California*. BSSA.
- Aki, K. (1965). *Maximum likelihood estimate of b in the formula log N = a − bM*. Bull. Earthq. Res. Inst.
- Utsu, T. (1966). *A statistical significance test of the difference in b-value between two earthquake groups*. J. Phys. Earth.
- Shi, Y. & Bolt, B. A. (1982). *The standard error of the magnitude-frequency b value*. BSSA.
- Gardner, J. K. & Knopoff, L. (1974). *Is the sequence of earthquakes in Southern California, with aftershocks removed, Poissonian?* BSSA.
- van Stiphout, T., Zhuang, J. & Marsan, D. (2012). *Seismicity declustering*. CORSSA.
- Woessner, J. & Wiemer, S. (2005). *Assessing the quality of earthquake catalogues*. BSSA.
- Gneiting, T. & Raftery, A. E. (2007). *Strictly proper scoring rules, prediction, and estimation*. JASA.
- Hyndman, R. J. & Athanasopoulos, G. *Forecasting: Principles and Practice* (validação com origem móvel, MASE).
- [USGS Earthquake Catalog API](https://earthquake.usgs.gov/fdsnws/event/1/)

## Licença

MIT. Os dados sísmicos são do U.S. Geological Survey e estão em domínio público.
