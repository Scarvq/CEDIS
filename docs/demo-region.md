# CEDIS Demo Region

> Fiktivní demonstrační data. Nejde o skutečný odjezd ani o provozovanou dopravu.

This independent TypeScript catalog follows the approved Stage A network. The published provenance is `source:cedis-demo`, version 1. The model and generator live under `src/transport` and use local data. See the [architecture](architecture.md) for future provider and search boundaries.

## Stops and interchange

`stop:NBN` represents the walkable Nový Brod, nádraží interchange complex with separate boarding areas for rail, bus, and tram. Changing trips there takes at least six minutes for every ordered pair of modes. The same-stop default elsewhere is also six minutes. Staying on the same trip requires zero transfers. The catalog defines no cross-stop walking links.

Buses share the approved railway stop IDs at Hrádek, Nový Brod, Javorov, Lhotice, and Staré Údolí. Velín, hostinec is a separate bus location about 182 m from the railway stop Velín. Coordinates are fictional WGS 84 metadata. Road and track geometry, walking distances, and platform assignments are outside this dataset.

Stop IDs prefix the following keys with `stop:`.

| Key | Name                       | Latitude | Longitude | Modes           |
| --- | -------------------------- | -------: | --------: | --------------- |
| HRA | Hrádek                     |  49.5620 |   15.0800 | rail, bus       |
| HRZ | Hrádek zastávka            |  49.5560 |   15.1400 | rail            |
| NBN | Nový Brod, nádraží         |  49.5500 |   15.2000 | rail, bus, tram |
| VLL | Velín louky                |  49.5420 |   15.2700 | rail            |
| VEL | Velín                      |  49.5350 |   15.3400 | rail            |
| JAV | Javorov                    |  49.6800 |   15.2300 | rail, bus       |
| JAL | Javorov lípa               |  49.6200 |   15.2150 | rail            |
| LHM | Lhotice most               |  49.4900 |   15.1750 | rail            |
| LHO | Lhotice                    |  49.4300 |   15.1600 | rail, bus       |
| UDM | Údolní mlýn                |  49.5100 |   15.1200 | rail            |
| STU | Staré Údolí                |  49.4700 |   15.0500 | rail, bus       |
| VEH | Velín, hostinec            |  49.5360 |   15.3420 | bus             |
| NAM | Nový Brod, náměstí         |  49.5540 |   15.1950 | tram            |
| NEM | Nový Brod, nemocnice       |  49.5590 |   15.1880 | tram            |
| SID | Nový Brod, sídliště        |  49.5650 |   15.1850 | tram            |
| PRU | Nový Brod, průmyslová zóna |  49.5420 |   15.2120 | tram            |

## Directional service profiles

R means **Regionální vlak** and calls at every stop on its corridor. S means **Spěšný vlak** and calls at the endpoints and the interchange. Odd rail numbers run in the listed corridor direction and even numbers run in reverse. The `-f` and `-r` suffixes distinguish directions for buses and trams. T-1 and T-2 are trams. Canonical route IDs begin with `route:`.

The operating window is **05:00 through 22:00**, inclusive. Rail and regional bus patterns repeat every **60 minutes** and trams every **15 minutes**. A trip is emitted only when its terminal arrival fits inside the window. Each profile sets its own departure phase and running and dwell times. A pair such as `7/8` represents arrival and departure offsets from the first departure, in minutes.

| Pattern | Stop sequence               | First departure | Call offsets                 | Last origin departure → terminal arrival |
| ------- | --------------------------- | --------------- | ---------------------------- | ---------------------------------------- |
| R-101   | HRA → HRZ → NBN → VLL → VEL | 05:04           | `0, 7/8, 15/17, 25/26, 34`   | 21:04 → 21:38                            |
| R-102   | VEL → VLL → NBN → HRZ → HRA | 05:11           | `0, 8/9, 16/18, 26/27, 35`   | 21:11 → 21:46                            |
| S-201   | HRA → NBN → VEL             | 05:30           | `0, 10/12, 25`               | 21:30 → 21:55                            |
| S-202   | VEL → NBN → HRA             | 05:35           | `0, 12/14, 24`               | 21:35 → 21:59                            |
| R-301   | JAV → JAL → NBN → LHM → LHO | 05:03           | `0, 10/11, 22/27, 37/38, 48` | 21:03 → 21:51                            |
| R-302   | LHO → LHM → NBN → JAL → JAV | 05:07           | `0, 11/12, 22/25, 36/37, 46` | 21:07 → 21:53                            |
| S-401   | JAV → NBN → LHO             | 05:25           | `0, 16/18, 34`               | 21:25 → 21:59                            |
| S-402   | LHO → NBN → JAV             | 05:23           | `0, 16/18, 35`               | 21:23 → 21:58                            |
| R-501   | NBN → UDM → STU             | 05:12           | `0, 13/14, 26`               | 21:12 → 21:38                            |
| R-502   | STU → UDM → NBN             | 05:02           | `0, 12/13, 25`               | 21:02 → 21:27                            |
| S-601   | NBN → STU                   | 05:36           | `0, 18`                      | 21:36 → 21:54                            |
| S-602   | STU → NBN                   | 05:32           | `0, 17`                      | 21:32 → 21:49                            |
| B-12-f  | HRA → NBN → LHO             | 05:12           | `0, 18/20, 46`               | 21:12 → 21:58                            |
| B-12-r  | LHO → NBN → HRA             | 05:09           | `0, 27/29, 48`               | 21:09 → 21:57                            |
| B-24-f  | JAV → NBN → VEH             | 05:06           | `0, 28/30, 51`               | 21:06 → 21:57                            |
| B-24-r  | VEH → NBN → JAV             | 05:05           | `0, 22/24, 53`               | 21:05 → 21:58                            |
| B-31-f  | NBN → STU                   | 05:30           | `0, 28`                      | 21:30 → 21:58                            |
| B-31-r  | STU → NBN                   | 05:15           | `0, 29`                      | 21:15 → 21:44                            |
| T-1-f   | NBN → NAM → NEM → SID       | 05:05           | `0, 3/4, 7/8, 10`            | 21:50 → 22:00                            |
| T-1-r   | SID → NEM → NAM → NBN       | 05:00           | `0, 3/4, 7/8, 12`            | 21:45 → 21:57                            |
| T-2-f   | NBN → PRU → SID             | 05:08           | `0, 4/5, 13`                 | 21:38 → 21:51                            |
| T-2-r   | SID → PRU → NBN             | 05:03           | `0, 8/9, 14`                 | 21:33 → 21:47                            |

Full service produces **16 stops, 22 directional patterns, 576 trips, and 1,932 stop-time records**. Each rail and bus pattern generates 17 trips. Each T-1 direction generates 68 and each T-2 direction generates 67.

## Calendar and materialization

`materializeDemoDay(date, calendar?)` accepts a Gregorian service date in `YYYY-MM-DD` format. Without an explicit calendar it uses `createRollingDemoCalendar()`, which spans **366 calendar days on either side of the current date in Europe/Prague**, including both endpoints. An explicit reference date may be passed to the rolling-calendar factory for reproducible bounds. The rolling calendar uses the same ID as its bounds advance.

`createDemoCalendar({ startDate, endDate, weekdays? })` creates an inclusive fixed range and defaults to all seven ISO weekdays. A malformed or out-of-range date raises a `RangeError`. A date inside the range on an excluded weekday produces an empty timetable. The explicit calendar can cover historical and future dates beyond the rolling range.

```ts
import {
  createDemoCalendar,
  materializeDemoDay,
} from "../src/transport/demo/materialize";

const calendar = createDemoCalendar({
  startDate: "2027-02-08",
  endDate: "2027-02-08",
});
const day = materializeDemoDay("2027-02-08", calendar);
```

Timetable events store integer minutes from **Prague local midnight**. The approved 05:00–22:00 service window is outside the overnight daylight-saving gaps and folds in Europe/Prague. Service-day offsets stay the same on winter, summer, and both daylight-saving transition dates. UTC midnight arithmetic handles the Gregorian date and weekday independently of the host timezone. The module returns local service times without converting them to UTC instants. Future service in overnight transition hours would require an explicit ambiguity policy.

Trips are emitted in catalog pattern order and then in ascending origin departure time. A trip ID identifies a route, date, and zero-based slot. A stop-time ID also identifies the zero-based call sequence. The first call has only a departure and the terminal call has only an arrival. A trip retains the same identity across calendar configurations that admit it.

## Acceptance cases

These scheduled examples use 2027-02-08 and Prague local time. Journey A is a rail-only fixture. B-12 also offers a direct trip from Hrádek at 08:12 to Lhotice at 08:58.

| Case              | Scheduled itinerary or outcome                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · Rail-to-rail  | R-101 Hrádek 08:04 → Nový Brod 08:19, R-301 Nový Brod 08:30 → Lhotice 08:51. Transfer 11 min, duration 47 min.                                                                          |
| B · Rail-to-tram  | R-502 Staré Údolí 08:02 → Nový Brod 08:27, T-1 Nový Brod 08:35 → nemocnice 08:42. Transfer 8 min, duration 40 min.                                                                      |
| C · Through bus   | B-24 Javorov 08:06 → Nový Brod 08:34/08:36 → Velín, hostinec 08:57. Zero transfers, duration 51 min.                                                                                    |
| Direct rail       | R-501 Nový Brod 08:12 → Údolní mlýn 08:25/08:26 → Staré Údolí 08:38.                                                                                                                    |
| Direct bus        | B-31 Nový Brod 08:30 → Staré Údolí 08:58.                                                                                                                                               |
| Transfer boundary | B-12 arrives at 08:30 and B-24 departs at 08:36, which is valid. B-31 arrives at 08:44 and S-202 departs at 08:49, which fails the six-minute minimum.                                  |
| Missed tram       | S-602 arrives at 08:49, too late for the 08:50 T-1. The 09:05 T-1 reaches nemocnice at 09:12.                                                                                           |
| Final service     | The 21:50 T-1 from Nový Brod allows the final boarding at nemocnice at 21:58 and reaches sídliště at exactly 22:00. At 21:59 there are no remaining departures from nemocnice that day. |

The transfer fixtures select the nominated scheduled trips directly. Infrastructure capacity, vehicle duties, and live service conditions are separate operational concerns.

## Presentation boundary

The approved Boroluh and Jasanov examples remain in the planner presentation fixture. Future UI integration can map explicit canonical itineraries to the existing screens when that phase is approved. This catalog supplies stops, routes, scheduled times, and transfer rules. Fare, occupancy, delay, and accessibility fields require their own sources.
