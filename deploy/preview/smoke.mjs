import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const origin = new URL(process.env.CEDIS_PREVIEW_SMOKE_ORIGIN ?? "");
assert.equal(origin.protocol, "https:", "Use an HTTPS preview origin");
assert.equal(origin.href, origin.origin + "/", "Supply only the HTTPS origin");

const credentialsFile = process.env.CEDIS_PREVIEW_SMOKE_AUTH_FILE;
assert(
  credentialsFile,
  "Set CEDIS_PREVIEW_SMOKE_AUTH_FILE to a private JSON file",
);
const { user, password } = JSON.parse(readFileSync(credentialsFile, "utf8"));
assert(
  typeof user === "string" &&
    user.length > 0 &&
    !user.includes(":") &&
    typeof password === "string" &&
    password.length > 0,
  "Expected a reviewer username and password",
);
const authorization =
  "Basic " + Buffer.from(user + ":" + password).toString("base64");

const search = "/api/journeys/search";
const stops = "/api/journeys/stops";
const network = "/api/maps/network";
const manifest = "/manifest.webmanifest";
const license = "/licenses/maplibre-gl.txt";
const demoWarning =
  "Fiktivní demonstrační data. Nejde o skutečný odjezd ani o provozovanou dopravu.";
const mapWarning =
  "Schematické znázornění. Trasy neodpovídají skutečné dopravní infrastruktuře.";
const reviewDate = "2027-02-08";
const query = {
  fromStopId: "stop:HRA",
  toStopId: "stop:LHO",
  serviceDate: reviewDate,
  departureFromMinutes: 480,
  allowedModes: ["rail"],
  maxTransfers: 1,
};

let denied = 0;
let authorized = 0;
let concurrent = 0;

async function request(path, init = {}, credential) {
  const url = new URL(path, origin);
  assert.equal(url.origin, origin.origin);
  const headers = new Headers(init.headers);
  if (credential) headers.set("authorization", credential);
  return fetch(url, {
    ...init,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
}

function post(body) {
  return {
    method: "POST",
    body,
    headers: { "content-type": "application/json" },
  };
}

function previewHeaders(response, path) {
  assert.equal(response.headers.get("cache-control"), "no-store", path);
  assert.equal(
    response.headers.get("x-robots-tag"),
    "noindex, nofollow, noarchive",
    path,
  );
  assert.equal(response.headers.get("server"), null, path);
  assert.equal(response.headers.get("set-cookie"), null, path);
}

async function deny(path, init, credential) {
  const response = await request(path, init, credential);
  assert.equal(response.status, 401, path);
  assert.match(
    response.headers.get("www-authenticate") ?? "",
    /^Basic realm=/,
    path,
  );
  previewHeaders(response, path);
  assert.equal(
    await response.text(),
    init?.method === "HEAD" ? "" : "Preview request unsuccessful.",
    path,
  );
  denied++;
}

async function allow(path, expected = 200, init) {
  const response = await request(path, init, authorization);
  assert.equal(response.status, expected, path);
  previewHeaders(response, path);
  if (path.startsWith("/api/") && expected !== 413) {
    assert.equal(
      response.headers.get("access-control-allow-origin"),
      null,
      path,
    );
    assert.equal(
      response.headers.get("cross-origin-resource-policy"),
      "same-origin",
      path,
    );
  }
  authorized++;
  return response;
}

const invalid =
  "Basic " +
  Buffer.from(user + ":incorrect-test-credential").toString("base64");
const searchRequest = post(JSON.stringify(query));
for (const [path, init] of [
  ["/", {}],
  ["/mapa", {}],
  [search, searchRequest],
  [stops, {}],
  [network, {}],
  [manifest, {}],
  [license, {}],
]) {
  await deny(path, init);
  await deny(path, init, invalid);
}
await deny(stops, { method: "HEAD" });
await deny(search, {
  method: "OPTIONS",
  headers: {
    origin: "https://preview-smoke.invalid",
    "access-control-request-method": "POST",
  },
});
await deny(network, {
  headers: {
    "x-forwarded-for": "127.0.0.1",
    "x-forwarded-proto": "https",
    "x-forwarded-user": user,
  },
});
await deny(search, post("x".repeat(17000)));

const page = await allow("/");
assert.match(
  page.headers.get("content-security-policy") ?? "",
  /worker-src 'self'/,
);
const html = await page.text();
assert(html.includes(demoWarning));
const plannerAsset = html.match(/src="(\/_next\/static\/[^"]+\.js)"/)?.[1];
const media = readdirSync(".next/static/media");
const plannerFont = media.find((name) =>
  /inter-latin-wght-normal\.[\w-]+\.woff2$/.test(name),
);
assert(
  plannerAsset && plannerFont,
  "Expected the planner script and bundled Latin font",
);
const worker = media.find((name) =>
  /^maplibre-gl-worker\.[\w-]+\.mjs$/.test(name),
);
assert(worker, "Run the smoke check from the same built artifact");
const workerPath = "/_next/static/media/" + worker;
for (const [path, mime] of [
  [plannerAsset, /javascript/],
  ["/_next/static/media/" + plannerFont, /woff2/],
  [workerPath, /javascript/],
]) {
  await deny(path);
  const asset = await allow(path);
  assert.match(asset.headers.get("content-type") ?? "", mime, path);
  await asset.arrayBuffer();
}
const mapHtml = await (await allow("/mapa")).text();
assert(mapHtml.includes(demoWarning) && mapHtml.includes(mapWarning));
const pwa = await (await allow(manifest)).json();
assert.equal(pwa.display, "standalone");
assert.equal(pwa.scope, "/");
for (const icon of pwa.icons) {
  await deny(icon.src);
  const image = await allow(icon.src);
  assert.match(image.headers.get("content-type") ?? "", /^image\/png/);
  const bytes = Buffer.from(await image.arrayBuffer());
  assert.equal(
    bytes.readUInt32BE(16) + "x" + bytes.readUInt32BE(20),
    icon.sizes,
  );
}
assert.equal(
  await (await allow(license)).text(),
  readFileSync("node_modules/maplibre-gl/LICENSE.txt", "utf8"),
);
const catalog = await (await allow(stops)).json();
assert.equal(catalog.fictional, true);
assert.equal(catalog.stops.length, 16);
const geo = await (await allow(network)).json();
assert.equal(geo.fictional, true);
assert.equal(geo.schematic, true);
assert.equal(geo.routes.features.length, 22);

async function approvedJourney() {
  const body = await (await allow(search, 200, searchRequest)).json();
  const trip = body.connections.find(
    (result) => result.departure === 484 && result.arrival === 531,
  );
  assert(trip, "The approved 08:04–08:51 rail journey should be present");
  assert.equal(trip.provenance.kind, "fictional");
  assert.equal(trip.transfers[0].waitMinutes, 11);
}
await approvedJourney();
const preflight = await allow(search, 204, {
  method: "OPTIONS",
  headers: {
    origin: "https://preview-smoke.invalid",
    "access-control-request-method": "POST",
  },
});
assert.match(preflight.headers.get("allow") ?? "", /\bPOST\b/);
for (const [body, code] of [
  ["{", "INVALID_JSON"],
  ["x".repeat(4097), "BODY_TOO_LARGE"],
]) {
  const error = await (await allow(search, 400, post(body))).json();
  assert.equal(error.error.code, code);
  assert.deepEqual(Object.keys(error).sort(), ["error", "ok"]);
}
const oversized = await allow(search, 413, post("x".repeat(17000)));
assert.equal(await oversized.text(), "Preview request unsuccessful.");
assert.equal(
  await (await allow(workerPath + ".map", 404)).headers.get("x-powered-by"),
  null,
);

for (let i = 0; i < 6; i++) await approvedJourney();
const samples = [];
for (let i = 0; i < 40; i++) {
  const start = performance.now();
  await approvedJourney();
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
const percentile = (p) =>
  Number(samples[Math.ceil(samples.length * p) - 1].toFixed(2));
await Promise.all(
  Array.from({ length: 24 }, async () => {
    await approvedJourney();
    concurrent++;
  }),
);
console.log(
  JSON.stringify({
    origin: origin.origin,
    denied,
    authorized,
    concurrent,
    search: {
      samples: samples.length,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
    },
  }),
);
