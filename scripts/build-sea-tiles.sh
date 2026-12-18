#!/usr/bin/env bash
# Builds sea.mbtiles: the sea alone, as vector tiles (layer `sea`), for the
# swell fill (CONFIG.mapbox.seaTiles, components/maps/fieldFill.ts).
#
# Source: OpenStreetMap's water polygons (the ocean from the OSM coastline,
# with estuaries and harbours but no lakes or rivers; ODbL, credit
# "© OpenStreetMap contributors"), from https://osmdata.openstreetmap.de.
# The coastline changes slowly; rebuilding every few months is plenty.
#
#   brew install tippecanoe
#   scripts/build-sea-tiles.sh /some/work/dir
#   MAPBOX_SECRET_TOKEN=sk.… node scripts/upload-sea-tiles.mjs /some/work/dir/sea.mbtiles
#
# Needs ~5 GB free in the work dir; takes ~10 minutes. Tiles stop at zoom 10
# (~10 m detail), and Mapbox scales them up past that.
set -euo pipefail

work="${1:?usage: build-sea-tiles.sh <work dir>}"
mkdir -p "$work/data"
cd "$work"

if [ ! -f water-polygons-split-4326.zip ]; then
  curl -fL -o water-polygons-split-4326.zip \
    https://osmdata.openstreetmap.de/download/water-polygons-split-4326.zip
fi
unzip -q -o water-polygons-split-4326.zip -d data

# One GeoJSON feature per line, for tippecanoe (-X drops the attributes).
npx -y -p shapefile@0.6.6 shp2json -n data/*/water_polygons.shp > sea.geojsonseq

# --detect-shared-borders: the source is cut into 1° squares; simplify their
# shared edges alike, so no seams open between them.
tippecanoe -o sea.mbtiles -l sea \
  -n "Sea (OSM water polygons)" -A "© OpenStreetMap contributors" \
  -Z0 -z10 -P --force -X \
  --detect-shared-borders --coalesce --coalesce-densest-as-needed \
  --no-tiny-polygon-reduction-at-maximum-zoom \
  sea.geojsonseq

ls -lh sea.mbtiles
