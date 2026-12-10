#!/usr/bin/env bash
# Image scan and SBOM (T8.6, ADR-049). Same command locally and in CI:
#   deploy/ci/scan.sh <image> [output dir]
# - Trivy (pinned image) fails on HIGH or CRITICAL vulnerabilities that HAVE a fix (unfixed ones cannot be acted on
#   and are listed in the report); accepted findings go into .trivyignore with a reason and a review date.
# - Secret scan of the image layers (a key baked into a layer fails the build).
# - SBOM in CycloneDX for the image (OS + npm) and `npm sbom` for the server's production dependencies.
set -euo pipefail
IMAGE=${1:?image}
OUT=${2:-sbom}
export MSYS_NO_PATHCONV=1
TRIVY=aquasec/trivy:0.70.0@sha256:be1190afcb28352bfddc4ddeb71470835d16462af68d310f9f4bca710961a41e
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
command -v cygpath >/dev/null && ROOT=$(cygpath -m "$ROOT")
mkdir -p "$ROOT/$OUT"

run_trivy() {
  docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v "$ROOT:/work" -w /work \
    -v ramz-trivy-cache:/root/.cache/trivy "$TRIVY" "$@"
}

echo "== vulnerabilities (HIGH, CRITICAL)"
run_trivy image --quiet --scanners vuln --severity HIGH,CRITICAL --ignorefile .trivyignore \
  --format table --output "$OUT/trivy-vulns.txt" "$IMAGE"
cat "$ROOT/$OUT/trivy-vulns.txt"
run_trivy image --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --ignorefile .trivyignore \
  --exit-code 1 --format table "$IMAGE" >/dev/null || {
  echo "FAIL: HIGH/CRITICAL vulnerabilities with a fix available (see $OUT/trivy-vulns.txt)"
  exit 1
}

echo "== secrets in image layers"
run_trivy image --quiet --scanners secret --exit-code 1 "$IMAGE"

echo "== SBOM"
run_trivy image --quiet --format cyclonedx --output "$OUT/image.cdx.json" "$IMAGE"
(cd "$ROOT" && npm sbom --omit=dev --workspace server --sbom-format cyclonedx >"$OUT/server-npm.cdx.json")
echo "written: $OUT/image.cdx.json, $OUT/server-npm.cdx.json, $OUT/trivy-vulns.txt"
