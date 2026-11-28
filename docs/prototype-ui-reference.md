# Prototype reference and production adaptation

The supplied archive is a standalone HTML/CSS/JavaScript prototype, not a production data source. Its bundled Inter font and license, icons, screens, scripts and demo-data generator were inspected alongside its layout and motion rules. It provides search, mock departures, tickets, saved items and profile screens; its mock journey behavior is not connected to the production routing engine.

The reference uses a compact mobile column and bottom tabs, shifting at 1024px to a centered header and two-column home. Controls are mostly 44px high, text generally 13–16px, page gutters 20px on mobile and 40px on desktop. It uses 14–24px radii, cyan/navy colors, and 120/180/280/380ms timings with an iOS-style easing curve. Screen changes use directional translations, focus management and saved scroll positions; selection, filters and tabs use state feedback. The reference has no production journey search, validated timetable, or operational MapLibre itinerary to replace the existing one.

Adopted: shared spacing, typography, radius and motion tokens; compact controls; consistent state feedback; divided, information-first transport rows; and the existing responsive production rails and reserved mobile navigation. Production routing, dates, autocomplete, validation, map, semantic route colors and accessibility remain authoritative.

Rejected: mock data and tickets/departures behavior, the cyan-heavy palette, 20–24px default radii, decorative skeleton animations, large screen slides, and hiding focus outlines. Production retains its neutral graphite/light colors and accessible contrast, with small 120–180ms feedback and reduced-motion support. The existing About screen and historical credit are retained.
