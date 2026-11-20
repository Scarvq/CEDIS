# Functional journey planner

## Experience

The home page at `/` searches the 16 canonical CEDIS stops. Type part of a name and select a match with the pointer or with the arrow keys and Enter. Escape closes the list. Stop IDs are resolved from the catalog. Swap exchanges both selected stops. Search preferences include train, regional bus, and tram, a maximum of 0, 1, 2, or unrestricted transfers, and 5, 10, or 20 displayed results.

The clock and date fields use Prague service time. The quick controls take the current instant from the browser clock, add the requested elapsed time, and then convert to Europe/Prague (including daylight saving and date rollover). The supported search window is 05:00–22:00 inclusive. Searches use the rolling fictional provider calendar, 366 days on either side of the current Prague date.

Mobile proceeds through search, results, and journey detail with back controls and the bottom dock. At 768px and above, the form and results are visible together and the navigation sits above them. Wide desktop layouts can show all three panels side by side. The persistent warning applies to every view. The theme switch remains under **Osobní → Nastavení**.

The details show actual ordered legs, their timed stop calls, and scheduled transfer waits and minimums. The displayed count reflects the returned connections. Results stay in the current planner session. The original design gallery is at `/spojeni`, and the saved examples and personal screens remain illustrative.

## HTTP API

The client reads `GET /api/journeys/stops` for the Czech-sorted list of `{ id, name }` records and the inclusive `calendar.startDate` and `calendar.endDate`. The catalog and search use the same demo provider and neither endpoint caches responses.

`POST /api/journeys/search` accepts up to 4,096 UTF-8 bytes of JSON with `Content-Type: application/json`. It rejects unknown fields and query parameters. The stop catalog also rejects query parameters. Unsupported methods return HTTP 405 with `METHOD_NOT_ALLOWED` and an `Allow` header. `OPTIONS` returns HTTP 204. A request for Hrádek to Nový Brod, sídliště:

```json
{
  "fromStopId": "stop:HRA",
  "toStopId": "stop:SID",
  "serviceDate": "2026-11-20",
  "departureFromMinutes": 480,
  "maxTransfers": 2,
  "maxResults": 5,
  "allowedModes": ["rail", "tram"]
}
```

The first four fields are required. Transfer limits are integers 0–14. The optional API default is 2. The UI's unrestricted selection sends 14, the safety cap based on the 16-stop network and the engine's nonrepeating-stop rule. Result limits are integers 1–20 and default to 5. When omitted, `allowedModes` defaults to all three modes. When provided, it must contain one or more distinct values from `rail`, `bus`, and `tram`.

A successful response has `ok: true`, `fictional: true`, provider `source` metadata, and a `connections` array of the engine's full serialized itineraries. For the example, the first connection on the demo timetable departs at 08:04 on R-101 and arrives at 08:45 on T-1, with a 16-minute wait at Nový Brod, nádraží and a 6-minute minimum. All times in the JSON are integer minutes after midnight in Prague. With `departureFromMinutes: 1320`, the same search returns this HTTP 200 response:

```json
{
  "ok": true,
  "fictional": true,
  "source": {
    "providerId": "cedis-demo",
    "regionName": "CEDIS Demo Region",
    "kind": "fictional",
    "sourceId": "source:cedis-demo",
    "sourceVersion": 1,
    "documentation": "docs/demo-region.md"
  },
  "connections": []
}
```

A valid Gregorian date outside the available calendar returns HTTP 422:

```json
{
  "ok": false,
  "error": {
    "code": "INVALID_SERVICE_DATE",
    "message": "Zvolené datum je mimo dostupný rozsah fiktivního jízdního řádu.",
    "field": "serviceDate"
  }
}
```

Invalid inputs, including invalid Gregorian dates, unknown stops, unsupported modes, and oversized bodies, return HTTP 400 with a stable code and a Czech message. Disabled or non-fictional providers and exhausted search work limits return HTTP 503. Unexpected calculation failures return HTTP 500. No exception or stack is serialized.

The `server-only` composition module is the API's entry to `JourneySearchEngine`, `ProviderRegistry`, and `CedisDemoProvider`. Client modules use the shared JSON contract and presentation types. Changing a search field aborts the current client request, and response identity checks protect the new state if an old response still arrives.
