#!/usr/bin/env bash
# Uses exclusively the disposable PostgreSQL service from GitHub Actions.
set -euo pipefail
: "${PG_CONTAINER:?Falta contenedor de PostgreSQL QA}"
test "$PGDATABASE" = keiko_qa
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/source/keiko/storage/receipts" "$tmp/restored"
docker exec "$PG_CONTAINER" pg_dump -U postgres -d keiko_qa --format=custom --no-owner --no-acl > "$tmp/source/keiko/database.dump"
test -s "$tmp/source/keiko/database.dump"
printf 'comprobante ficticio QA\n' > "$tmp/source/keiko/storage/receipts/factura.txt"
(cd "$tmp/source/keiko" && sha256sum database.dump storage/receipts/factura.txt > SHA256SUMS)
tar -C "$tmp/source" -czf "$tmp/backup.tar.gz" keiko
age-keygen -o "$tmp/qa-key.txt" >/dev/null 2>&1
recipient=$(age-keygen -y "$tmp/qa-key.txt")
age -r "$recipient" -o "$tmp/backup.tar.gz.age" "$tmp/backup.tar.gz"
rm -rf "$tmp/source" "$tmp/backup.tar.gz"
age -d -i "$tmp/qa-key.txt" -o "$tmp/recovered.tar.gz" "$tmp/backup.tar.gz.age"
tar -C "$tmp/restored" -xzf "$tmp/recovered.tar.gz"
(cd "$tmp/restored/keiko" && sha256sum -c SHA256SUMS)
docker exec "$PG_CONTAINER" createdb -U postgres keiko_qa_restored
docker exec -i "$PG_CONTAINER" pg_restore -U postgres -d keiko_qa_restored --exit-on-error --no-owner --no-acl < "$tmp/restored/keiko/database.dump"
expected=$(docker exec "$PG_CONTAINER" psql -U postgres -d keiko_qa -Atc "select md5(payload::text) from public.keiko_app_state where id='primary'")
actual=$(docker exec "$PG_CONTAINER" psql -U postgres -d keiko_qa_restored -Atc "select md5(payload::text) from public.keiko_app_state where id='primary'")
test -n "$expected" && test "$expected" = "$actual"
grep -qx 'comprobante ficticio QA' "$tmp/restored/keiko/storage/receipts/factura.txt"
echo 'Restauración QA: PostgreSQL, archivo de Storage ficticio, cifrado age e integridad aprobados'
