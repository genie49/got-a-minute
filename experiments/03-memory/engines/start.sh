#!/usr/bin/env bash
# 겨뤄 볼 엔진 서버들을 이 컴퓨터에만 열어요. 모델과 임베딩은 모두 proxy.ts를 거쳐서, 컨테이너에는 진짜 키가 없어요.
# 다시 실행하면 처음 상태로 돌아가고, `docker rm -f $(docker ps -aq --filter name=memlab)`로 지워요.
set -euo pipefail
MODEL=http://host.docker.internal:8790
HINDSIGHT=images.hindsight.ai/hindsight:1.4.1-slim
HONCHO=ghcr.io/plastic-labs/honcho:latest

docker rm -f memlab-hindsight memlab-honcho-api memlab-honcho-deriver memlab-pg >/dev/null 2>&1 || true
docker network inspect memlab >/dev/null 2>&1 || docker network create memlab >/dev/null
docker run -d --name memlab-pg --network memlab -p 127.0.0.1:55440:5432 \
  -e POSTGRES_USER=memlab -e POSTGRES_PASSWORD=memlab -e POSTGRES_DB=memlab \
  pgvector/pgvector:pg17 >/dev/null
until docker exec memlab-pg pg_isready -h 127.0.0.1 -U memlab >/dev/null 2>&1; do sleep 0.5; done
for db in hindsight honcho mem0 mastra baseline; do
  docker exec memlab-pg createdb -U memlab "$db"
  docker exec memlab-pg psql -qU memlab -d "$db" -c 'create extension vector' -c 'create extension pg_trgm'
done

docker run -d --name memlab-hindsight --network memlab -p 127.0.0.1:8888:8888 \
  -e HINDSIGHT_ENABLE_CP=false \
  -e HINDSIGHT_API_DATABASE_URL=postgresql://memlab:memlab@memlab-pg:5432/hindsight \
  -e HINDSIGHT_API_LLM_PROVIDER=openai \
  -e HINDSIGHT_API_LLM_BASE_URL=$MODEL/hindsight/v1 \
  -e HINDSIGHT_API_LLM_API_KEY=local \
  -e HINDSIGHT_API_LLM_MODEL=friend \
  -e HINDSIGHT_API_SKIP_LLM_VERIFICATION=true \
  -e HINDSIGHT_API_EMBEDDINGS_PROVIDER=tei \
  -e HINDSIGHT_API_EMBEDDINGS_TEI_URL=$MODEL/hindsight \
  -e HINDSIGHT_API_RERANKER_PROVIDER=rrf \
  $HINDSIGHT >/dev/null

settings=$(mktemp)
trap 'rm -f "$settings"' EXIT
cat > "$settings" <<END
DB_CONNECTION_URI=postgresql+psycopg://memlab:memlab@memlab-pg:5432/honcho
AUTH_USE_AUTH=false
CACHE_ENABLED=false
TELEMETRY_ENABLED=false
SENTRY_ENABLED=false
LLM_OPENAI_API_KEY=local
EMBEDDING_VECTOR_DIMENSIONS=1024
EMBEDDING_MODEL_CONFIG__TRANSPORT=openai
EMBEDDING_MODEL_CONFIG__MODEL=BAAI/bge-m3
EMBEDDING_MODEL_CONFIG__OVERRIDES__BASE_URL=$MODEL/honcho/v1
DERIVER_FLUSH_ENABLED=true
DERIVER_POLLING_STARTUP_JITTER_SECONDS=0
END
for part in DERIVER SUMMARY DREAM_DEDUCTION DREAM_INDUCTION DIALECTIC_LEVELS__minimal_ \
  DIALECTIC_LEVELS__low_ DIALECTIC_LEVELS__medium_ DIALECTIC_LEVELS__high_ DIALECTIC_LEVELS__max_; do
  cat >> "$settings" <<END
${part}_MODEL_CONFIG__TRANSPORT=openai
${part}_MODEL_CONFIG__MODEL=friend
${part}_MODEL_CONFIG__OVERRIDES__BASE_URL=$MODEL/honcho/v1
END
done
# 처음 만드는 표는 늘 1536칸이라, 임베딩 크기에 맞게 한 번 더 고쳐야 켜져요.
docker run --rm --network memlab --env-file "$settings" --entrypoint sh $HONCHO -c \
  'cd /app && .venv/bin/python scripts/provision_db.py && .venv/bin/python scripts/configure_embeddings.py --yes' >/dev/null 2>&1
docker run -d --name memlab-honcho-api --network memlab -p 127.0.0.1:8000:8000 \
  --env-file "$settings" --entrypoint sh $HONCHO docker/entrypoint.sh >/dev/null
docker run -d --name memlab-honcho-deriver --network memlab \
  --env-file "$settings" --entrypoint /app/.venv/bin/python $HONCHO -m src.deriver >/dev/null

for url in http://127.0.0.1:8888/health http://127.0.0.1:8000/health; do
  until curl -sf $url >/dev/null; do sleep 1; done
done
echo "Hindsight 8888, Honcho 8000, PostgreSQL 55440"
