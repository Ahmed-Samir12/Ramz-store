// Docker HEALTHCHECK (T8.6). Liveness only: "is the process answering?". A database outage must not make Docker
// restart a healthy app in a loop; readiness (/healthz) is what the deploy script and Nginx switch-over look at.
// Plain node, no curl in the image. Exit 0 = healthy, 1 = unhealthy.
const port = Number(process.env.PORT) || 3000;

try {
  const res = await fetch(`http://127.0.0.1:${port}/livez`, { signal: AbortSignal.timeout(2_000) });
  process.exit(res.ok ? 0 : 1);
} catch {
  process.exit(1);
}
