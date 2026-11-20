import { cpus, platform } from "node:os";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  logLevel: "silent",
  server: { middlewareMode: true, hmr: false, ws: false },
});

const serviceDate = "2027-02-08";
const warmupCount = 10;
const sampleCount = 50;
const cases = [
  [
    "Journey A",
    {
      fromStopId: "stop:HRA",
      toStopId: "stop:LHO",
      departureFromMinutes: 480,
      allowedModes: ["rail"],
    },
    true,
  ],
  [
    "Journey B",
    { fromStopId: "stop:STU", toStopId: "stop:NEM", departureFromMinutes: 480 },
    true,
  ],
  [
    "Journey C",
    {
      fromStopId: "stop:JAV",
      toStopId: "stop:VEH",
      departureFromMinutes: 480,
      allowedModes: ["bus"],
      maxTransfers: 0,
    },
    true,
  ],
  [
    "Opening day, up to four transfers",
    {
      fromStopId: "stop:HRA",
      toStopId: "stop:SID",
      departureFromMinutes: 300,
      maxTransfers: 4,
    },
    true,
  ],
  [
    "After last boarding",
    {
      fromStopId: "stop:NEM",
      toStopId: "stop:SID",
      departureFromMinutes: 1319,
    },
    false,
  ],
];

function percentile(sorted, fraction) {
  return sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(2);
}

try {
  const { JourneySearchEngine } = await vite.ssrLoadModule(
    "/src/search/index.ts",
  );
  const { createDemoCalendar } = await vite.ssrLoadModule(
    "/src/transport/demo/materialize.ts",
  );
  const engine = new JourneySearchEngine({
    calendar: createDemoCalendar({
      startDate: serviceDate,
      endDate: serviceDate,
    }),
  });
  const measurements = [];

  for (const [name, parameters, expectsResults] of cases) {
    const query = { ...parameters, serviceDate };
    const results = await engine.search(query);
    if (expectsResults !== results.length > 0) {
      throw new Error("Unexpected search result for " + name);
    }
    for (let i = 0; i < warmupCount; i++) await engine.search(query);

    const times = [];
    for (let i = 0; i < sampleCount; i++) {
      const started = performance.now();
      await engine.search(query);
      times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    measurements.push({
      query: name,
      results: results.length,
      samples: times.length,
      "p50 ms": percentile(times, 0.5),
      "p95 ms": percentile(times, 0.95),
    });
  }

  console.log(
    platform() + " / Node " + process.version + " / " + cpus()[0]?.model.trim(),
  );
  console.log(
    warmupCount +
      " warmups per case. Sequential end-to-end queries through the provider registry.",
  );
  console.table(measurements);
} finally {
  await vite.close();
}
