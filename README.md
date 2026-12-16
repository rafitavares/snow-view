# Snow View

Interactive ski piste map with the slope profile of every piste, drawn on top of official topographic maps.

**Open the app:** https://rafitavares.github.io/snow-view/

Resorts: **Flims Laax Falera**, **Flumserberg**, **Brunni-Alpthal**, **Hoch-Ybrig**, **Davos Klosters – Parsenn**, **Davos – Jakobshorn**, **Arosa Lenzerheide**, **La Robella – Buttes** and, in Germany, **Wurmberg – Braunlage**. Pick the resort in the menu next to the Snow View name.

## What it does

- Three swisstopo base maps to choose from: winter map, national map and aerial photo, plus an optional layer showing slopes steeper than 30°. Outside Switzerland: OpenTopoMap, OpenStreetMap and Esri aerial imagery.
- Pistes drawn on top of the map, coloured by difficulty (blue, red, black, yellow) or by the slope of each stretch. Each piste's number is shown on the map; unnumbered pistes get a round marker.
- Tap anywhere on a piste to open:
  - classification and grooming (groomed or off-piste);
  - length, vertical drop and altitudes;
  - average slope, maximum over 100 m and maximum over 50 m, in % and degrees;
  - a colour-coded descent profile: move your finger along the chart and the matching point shows on the map;
  - the share of the piste in each slope band;
  - notes: stretches above the colour's limit, steep pitches, flats, uphills and snowboarding tips.
- **Uphills in black:** any stretch where the terrain climbs at least 1 m (2 m outside Switzerland) is shown in black with a white outline, on the map and in the profile. The panel lists the height and position of each uphill.
- **Filters:** by colour (blue, red, black, yellow) and by maximum slope, using the steepest 100 m stretch of each piste rather than its colour, so a blue run with a steep pitch is filtered out too.
- **Best for snowboarding:** each piste gets a 0–100 score for an easy ride: gentle carving, riding switch, without picking up too much speed. The score rewards:
  - an average slope between 8 and 18%;
  - no steep stretches (above 20–25% over 100 m);
  - no uphills and few flats;
  - a steady descent, with little variation between 50 m stretches;
  - groomed snow;
  - a wide piste, when the map gives the width.

  The filter shows only pistes scoring 70 or more, and there is a Top 10 per resort. Each piste's panel shows the score and the reasons.
- **Full descents, lift to lift:** nobody starts a run halfway up the mountain. Tap piste 11 and the app shows the whole way down it belongs to, e.g. 10 + 11 + 30: where you leave the lift, every piste on the way and the lift you reach. Profile, slope, score and Top 10 all use the full descent.
  - If a piste forks, the other ways down are listed too.
  - "Only section" switches back to the single stretch.
  - Pistes with no lift at one end (or at both) say so, and an unconnected piste is shown on its own.
  - With a filter on, the hidden pistes you still need to reach a lift stay on the map as thin dotted lines.
- **Snowshoe trails:** dashed in pink, with length, climb, time, SAC difficulty (WT1–WT6) and profile. Optional layer with the wildlife quiet zones. Groomed winter walking paths are left out: they are not snowshoe trails.
- **Favourites:** a starred piste gets a gold outline on the map. There is a favourites list and a "favourites only" filter. Everything is saved on the device.
- **Official map:** the "Official map" button opens the piste map published by the resort itself (`official` field in `resorts.json`).
- **Lifts** drawn on the map with their type. Drag lifts are dashed.
- **On your phone:** can be installed as an app ("Add to Home Screen") and keeps the map tiles you have already viewed, for use with a weak signal.

## Where the data comes from

| Data | Source |
|---|---|
| Piste and lift routes | [OpenStreetMap](https://www.openstreetmap.org/copyright) (Overpass / API 0.6) |
| Altitudes (Switzerland) | swisstopo swissALTI3D (profile API `api3.geo.admin.ch`) |
| Snowshoe trails | swisstopo / Swiss Alpine Club snowshoe routes (non-commercial use is free; commercial use needs permission) and OpenStreetMap |
| Wildlife quiet zones | Federal Office for the Environment (FOEN) |
| Altitudes (elsewhere) | EU-DEM 25 m via [Open Topo Data](https://www.opentopodata.org) |
| Base maps | swisstopo WMTS (Open Government Data); elsewhere OpenTopoMap, OpenStreetMap, Esri World Imagery |

Each resort's data is prebuilt in `data/<resort>.json` by GitHub Actions (`.github/workflows/build-data.yml`), which runs whenever `resorts.json` changes and once a month to pick up piste changes. The app opens these files instantly. If a resort's file does not exist yet, the app fetches the data directly in the browser (1–2 minutes) and stores it on the device.

**Limits:** slope is measured along the piste's line in OpenStreetMap. For pistes mapped as areas, the app uses the area's centre line; very irregular areas are flagged as "profile not reliable". On a wide piste, your own line can change the slope of a short stretch by a few percentage points.

## Adding a resort

Add an object to `resorts.json`:

```json
{
  "id": "davos",
  "name": "Davos Klosters",
  "country": "CH",
  "bbox": [9.75, 46.75, 9.95, 46.88],
  "center": [46.80, 9.83],
  "zoom": 13
}
```

`bbox` is the map area: west, south, east, north, in degrees. Outside Switzerland, set `"country"` to the country code and add `"dem": "eudem25m"`: altitudes then come from EU-DEM 25 m (Open Topo Data) and the base maps switch to OpenTopoMap, OpenStreetMap and Esri imagery. Optional: `view` (`[[south, west], [north, east]]`) sets the initial view when a resort has long routes at its edges, and `official` lists links to the resort's own piste map. The resort appears in the resort menu; you can also open it directly with `?r=davos` at the end of the address.

## Piste classification (Switzerland)

| Colour | Meaning |
|---|---|
| Blue | Easy. Up to 25% slope, except for short stretches |
| Red | Intermediate. Up to 40%, except for short stretches |
| Black | Difficult. Steeper than 40% |
| Yellow | Freeride route (Abfahrtsroute): marked and protected against avalanches, but not groomed |

## Releasing

Scripts and styles carry a version (`?v=...`) in `index.html` and in the `import` lines of `js/*.js`. Change it everywhere when publishing, so browsers do not keep the old files.

## Structure

```
index.html              page
css/style.css           styles
js/app.js               map, panel, filters, favourites, search
js/descents.js          chains pistes into full descents, lift to lift
js/snowshoe.js          snowshoe trails: selection, names, climb and time
js/analysis.js          profile maths, classification, snowboard score, texts
js/builder.js           data fetching (OpenStreetMap + swisstopo / Open Topo Data) and on-device cache
tools/build-data.mjs    builds data/*.json (run by GitHub Actions)
tools/test-descents.mjs checks the lift-to-lift rule on a simple example
resorts.json            list of resorts
sw.js                   removes the offline copies kept by old versions
```
