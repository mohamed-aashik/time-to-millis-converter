# Milliseconds ⇄ Date/Time (Time Zones)

A small, dependency‑free (no build) web tool to convert between Unix epoch milliseconds and human date/time with full timezone awareness. Handles DST gaps and folds, warns about precision for very large integers, and lets you swap the conversion direction on the fly.

## Features

-   Two‑way conversion: Date/Time → Milliseconds and Milliseconds → Date/Time
-   Timezone search: Uses IANA zone names (e.g., `Europe/Berlin`, `Asia/Kolkata`)
-   DST handling:
    -   Detects invalid local times during DST gaps and suggests the nearest valid instant
    -   Detects ambiguous times during DST fall‑back; uses the earlier offset by default
-   Swapable mode: Toggle which field is the input (swap button)
-   Milliseconds visibility: Option to display .SSS in the date/time input
-   Quick actions: “Now” button for current time; copy milliseconds to clipboard
-   No build step: Just open `index.html` in a modern browser

## How It Works

-   Time math is performed using Luxon (loaded via CDN) against the browser’s IANA time zone database.
-   Local date/time → epoch milliseconds:
    -   Parses the local date/time in the chosen zone
    -   If the time is invalid (DST gap), finds a nearby valid instant and surfaces a suggestion
    -   If the time is ambiguous (DST fold), identifies the later instant; the earlier instant is used by default
-   Epoch milliseconds → local date/time:
    -   Renders the instant in the chosen zone and also shows ISO strings for both the zone and UTC
-   Large integer safety:
    -   Accepts strings and BigInt‑sized inputs, but warns when values exceed JavaScript’s safe integer range

## Getting Started

-   Open `index.html` directly in your browser, or serve the folder with a static server.
    -   Because libraries are loaded via CDN, internet access is required.
    -   No build tools or package installs are needed.

Example using a simple static server:

```
# Any local server works; here are a few options
# Python
python3 -m http.server 8000
# Node (http-server)
# npx http-server -p 8000
```

Then visit `http://localhost:8000/` and open `index.html`.

## Usage Tips

-   Time zones: Start typing to filter IANA zone names; your browser’s supported list is used when available.
-   Swap mode: Use the ↕︎ button to choose whether Date/Time or Milliseconds is the active input.
-   Milliseconds display: Toggle “Show milliseconds” to include .SSS in the visible Date/Time field.
-   DST messages:
    -   “Invalid local time” indicates a DST gap; a nearby valid ISO instant is suggested
    -   “Ambiguous time” indicates a DST fold; the earlier offset is used by default

## Files

-   `index.html`: Markup and script/style includes (Bootstrap, Flatpickr, Luxon via CDN)
-   `app.js`: Conversion logic, timezone handling, UI wiring, and mode switching
-   `styles.css`: Lightweight styling for layout, inputs, and icons

## Tech Notes

-   Framework: Vanilla JS
-   Date/Time library: Luxon (global `luxon` from CDN)
-   Picker: Flatpickr for calendar/time input (CDN)
-   Styling: Bootstrap 5 (CDN) + custom CSS

## Limitations

-   Browser time zone data: Results depend on the user’s browser and OS time zone database.
-   Offline use: Since libraries are from CDNs, the page needs internet access unless you self‑host the assets.
-   Very large timestamps: Rendering beyond JavaScript’s `Number` safe range may be imprecise; the UI warns when detected.

## License

NONE
