# CEDIS brand palette

CEDIS brand navy is **#01143B**, the most frequent opaque navy pixel in the inner 84% of the header wordmark at `public/icons/cedis-wordmark.webp`. It belongs to the brand artwork and the light theme's primary action. The dark application canvas uses cool graphite **#09111C**. The slightly bluer `#0A1220` was also previewed. The chosen value leaves more separation between the canvas and the neutral panels.

| Token                                 | Dark      | Light                 |
| ------------------------------------- | --------- | --------------------- |
| Brand navy                            | `#01143B` | `#01143B`             |
| Canvas                                | `#09111C` | `#F4F5F7`             |
| Primary surface                       | `#10151C` | `#FFFFFF`             |
| Secondary surface and dark map canvas | `#141A22` | `#F8F9FB`             |
| Raised and interaction surface        | `#19212B` | `#EDF0F4` / `#E6EDF2` |
| Selected journey surface              | `#1C2632` | `#EDF0F4`             |
| Divider                               | `#2A3440` | `#D6DDE5`             |
| Control and selection border          | `#647589` | `#788698`             |
| Primary text                          | `#F2F4F7` | `#142035`             |
| Secondary text                        | `#B4BEC9` | `#38495E`             |
| Muted text                            | `#8B97A5` | `#526176`             |
| Disabled action text                  | `#8793A0` | `#526176`             |
| Interaction and focus                 | `#709EAE` | `#285C70`             |
| Primary action                        | `#355A78` | `#01143B`             |
| Primary action hover                  | `#416783` | `#173461`             |
| Primary action pressed                | `#2C4D67` | `#0B2450`             |
| Primary action label                  | `#FFFFFF` | `#FFFFFF`             |
| Brand red                             | `#EF3038` | `#EF3038`             |

| Semantic role                          | Dark text / badge fill | Light text / badge fill |
| -------------------------------------- | ---------------------- | ----------------------- |
| Rail                                   | `#8FA2FF` / `#232E4D`  | `#384BB5` / `#E6EAFA`   |
| Bus                                    | `#FFB850` / `#332D30`  | `#865300` / `#FAECD9`   |
| Tram                                   | `#FF85A2` / `#35273E`  | `#9A324E` / `#F9E8EE`   |
| Trolleybus in the illustrative gallery | `#C298FF` / `#2D2949`  | `#6E399D` / `#EEE4FA`   |
| Map transfer marker                    | `#FFBB58`              | `#6F4400`               |

The dark map canvas matches the secondary surface. The light schematic canvas uses `#EAF1FA`. The selected journey uses a neutral fill with a control border and a leading accent. The navigation and map controls use the same dark surface scale as the planner.

Across the five dark base surfaces, the lowest calculated contrast is 13.88:1 for primary text, 8.12:1 for secondary text, 5.15:1 for muted text, 4.89:1 for disabled action text, and 5.24:1 for links and focus. The control border measures at least 3.24:1. White text on the steel-blue primary action measures 7.28:1 by default and at least 6.01:1 across its interaction states. Dark transport badges retain at least 5.59:1 contrast.

The dark header applies a same-origin SVG matte filter to the existing 384 × 114 wordmark. It removes the near-zero-red navy background and retains the red and white artwork, original image proportions, and soft edges. The light header keeps the original backing for contrast. The original wordmark and navy-backed install icons remain available.

The transport picker uses the existing rail, regional bus, and tram modes. `Vše` restores all three. The filters keep a neutral selected fill and show a check as well as the semantic accent. `Bez přestupu` uses the existing `maxTransfers: 0` request and restores the previous limit when turned off.

The search returns a capped, dominance-filtered set ordered by arrival, then transfer count, duration, departure, and a stable ID. The API has no ranking preference parameter. Sorting the returned subset would not reliably find the shortest, earliest-departing, or fewest-transfer journey across the full timetable, so those preferences are not offered.
