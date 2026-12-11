#!/usr/bin/env bash
# CI-only. No external target parameter, no published ports, no credentials.
set -euo pipefail
if [[ "$#" -ne 1 ]]; then echo 'Usage: run-zap-lab.sh <pinned BenchmarkJava checkout>' >&2; exit 2; fi
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
src="$(cd "$1" && pwd)"
expected=1357c9b0250a5d39558e1ded1dac609d63b18318
[[ "$(git -C "$src" rev-parse HEAD)" == "$expected" ]]
[[ -z "$(git -C "$src" status --porcelain)" ]]
node "$here/baseline.mjs" --expected "$src/expectedresults-1.2.csv" >/dev/null
zap_tag=zaproxy/zap-stable:2.17.0
suffix="$$-${RANDOM}"
network="gcr-lab-$suffix"
app="gcr-benchmark-$suffix"
image="gcr-benchmark:$suffix"
cleanup() {
  docker rm -f "$app" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker pull "$zap_tag"
zap_image="$(docker image inspect --format '{{.Id}}' "$zap_tag")"
docker image inspect --format 'ZAP image: {{json .RepoDigests}}' "$zap_tag"
docker build --file "$here/Dockerfile.lab" --tag "$image" "$src"
docker network create --internal "$network" >/dev/null
[[ "$(docker network inspect --format '{{.Internal}}' "$network")" == true ]]
docker run --detach --name "$app" --network "$network" --network-alias benchmark \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --memory 2g "$image" >/dev/null
ready=false
for ((i=0;i<60;i++)); do
  if docker run --rm --network "$network" --cap-drop ALL --security-opt no-new-privileges \
      --entrypoint curl "$zap_image" --silent --show-error --fail --insecure --max-time 5 \
      --output /dev/null https://benchmark:8443/benchmark/; then ready=true; break; fi
  sleep 3
done
if [[ "$ready" != true ]]; then docker logs --tail 80 "$app" >&2; exit 1; fi
# ZAP's own requestor, passive engine and assertion framework execute the tests.
# No raw requests, cookie values, sessions or reports are uploaded.
timeout 300 docker run --rm --network "$network" --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 512 --memory 2g --mount "type=bind,src=$here/zap-cookie-smoke.yaml,dst=/zap/wrk/plan.yaml,readonly" \
  "$zap_image" zap.sh -cmd -autorun /zap/wrk/plan.yaml
printf 'ZAP lab smoke gate passed: 2 selected cases; not a full benchmark score.\n'
