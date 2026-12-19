// Generates a large *synthetic* Playwright-style JSON report (deterministic) so we can see how
// report processing scales: think "a year of CI history merged into one file".
// usage: node gen-synthetic-report.mjs <out.json> [numberOfTests]
import { createWriteStream, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const out = process.argv[2];
const N = Number(process.argv[3] || 200_000);
if (!out) {
  console.error("usage: gen-synthetic-report.mjs <out.json> [n]");
  process.exit(2);
}

let seed = 42; // small deterministic PRNG (mulberry32)
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const FILES = 400;
const perFile = Math.ceil(N / FILES);
mkdirSync(dirname(out), { recursive: true });
const stream = createWriteStream(out);
stream.write('{"config":{},"suites":[');
let written = 0;
for (let f = 0; f < FILES && written < N; f++) {
  const file = `tests/area-${String(f).padStart(3, "0")}/feature-${f}.spec.ts`;
  const specs = [];
  for (let i = 0; i < perFile && written < N; i++, written++) {
    const r = rand();
    const status = r < 0.93 ? "expected" : r < 0.96 ? "flaky" : r < 0.99 ? "unexpected" : "skipped";
    const attempts = status === "flaky" ? 2 : 1;
    const results = Array.from({ length: attempts }, (_, a) => ({
      workerIndex: Math.floor(rand() * 8),
      status:
        status === "flaky" && a === 0 ? "failed" : status === "unexpected" ? "failed" : "passed",
      duration: 200 + Math.floor(rand() * rand() * 20000),
      errors: [],
      stdout: [],
      stderr: [],
      retry: a,
      startTime: "2026-01-01T00:00:00.000Z",
      attachments: [],
    }));
    specs.push({
      title: `scenario ${f}-${i} behaves correctly`,
      ok: status === "expected",
      tags: [],
      tests: [
        {
          timeout: 30000,
          annotations: [],
          expectedStatus: "passed",
          projectId: "chromium",
          projectName: "chromium",
          results,
          status,
        },
      ],
      id: `${f}-${i}`,
      file,
      line: 10 + i,
      column: 3,
    });
  }
  stream.write(
    `${f ? "," : ""}${JSON.stringify({ title: file, file, column: 0, line: 0, specs, suites: [] })}`,
  );
}
stream.end("]}");
stream.on("finish", () => console.error(`wrote ${written} tests to ${out}`));
