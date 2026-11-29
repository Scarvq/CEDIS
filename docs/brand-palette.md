# CEDIS brand palette

The dark canvas uses **#01143B** (RGB 1, 20, 59). This was the most frequent opaque navy pixel in the inner 84% of the production header wordmark at `public/icons/cedis-wordmark.webp`. The sample excludes the perimeter, non-navy lettering, and the red sign. Several pixels in the clear upper interior also read exactly RGB 1, 20, 59. The PNG install icons have a different dominant navy, #001A3F. The interface matches the wordmark because that is the artwork displayed against the page.

| Token                        | Dark      | Light     |
| ---------------------------- | --------- | --------- |
| Canvas                       | `#01143B` | `#F4F5F7` |
| Surface                      | `#0B1D40` | `#FFFFFF` |
| Inset surface                | `#081A3C` | `#F8F9FB` |
| Raised and selected surface  | `#14284A` | `#EDF0F4` |
| Divider                      | `#344863` | `#D6DDE5` |
| Control and selection border | `#647C9A` | `#788698` |
| Primary text                 | `#EEF3FA` | `#142035` |
| Secondary text               | `#C4D0E0` | `#38495E` |
| Muted text                   | `#A6B7CD` | `#526176` |
| Interaction and focus        | `#8DB9C7` | `#285C70` |
| Interaction surface          | `#15294B` | `#E6EDF2` |
| Primary action               | `#254C7C` | `#01143B` |
| Primary action hover         | `#315C8E` | `#173461` |
| Primary action pressed       | `#1D3D66` | `#0B2450` |
| Primary action label         | `#FFFFFF` | `#FFFFFF` |
| Brand red                    | `#EF3038` | `#EF3038` |

| Semantic role                          | Dark text / badge fill | Light text / badge fill |
| -------------------------------------- | ---------------------- | ----------------------- |
| Rail                                   | `#8FA2FF` / `#232E4D`  | `#384BB5` / `#E6EAFA`   |
| Bus                                    | `#FFB850` / `#332D30`  | `#865300` / `#FAECD9`   |
| Tram                                   | `#FF85A2` / `#35273E`  | `#9A324E` / `#F9E8EE`   |
| Trolleybus in the illustrative gallery | `#C298FF` / `#2D2949`  | `#6E399D` / `#EEE4FA`   |
| Map transfer marker                    | `#FFBB58`              | `#6F4400`               |

The dark map canvas matches the inset token. The light schematic canvas remains `#EAF1FA`. Selection uses the raised surface, a distinct border, and the interaction color on the leading edge. The theme control uses the raised surface when active.

Calculated worst-case text contrast over the four base surfaces is 13.15:1 for primary dark text and 14.27:1 for primary light text. Muted text measures 7.18:1 in dark and 5.52:1 in light. The white primary action label measures at least 6.88:1 across both themes and its default, hover, and pressed states. Route badge text measures at least 5.56:1 across both themes. Interactive borders measure at least 3.24:1 against the base surfaces, and the focus color measures at least 6.43:1.
