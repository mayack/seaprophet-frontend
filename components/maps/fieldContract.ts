// Generated from seaprophet-polvo/src/services/fieldContract.ts by its
// `npm run sync:contract`. Edit it there, not here.

/**
 * The map fields' meta, as GET /api/wind/meta and /api/swell/meta serve it
 * (in the response's `data`). Each frame at /frame/:index is width × height
 * points, row-major from the north-west corner, each point's bytes as the
 * field describes below.
 *
 * Canonical here. The frontend's components/maps/fieldContract.ts is a copy
 * written by `npm run sync:contract`; polvo's tests fail while they differ.
 * Types only, no imports, so the copy compiles on its own.
 */

/** The grid: rows from lat0 southwards, columns from lon0 eastwards. */
export interface FieldGridMeta {
  width: number;
  height: number;
  /** Longitude of column 0 (°). */
  lon0: number;
  /** Latitude of row 0 (°). */
  lat0: number;
  /** Grid spacing (°). */
  step: number;
}

export interface FieldMetaBase extends FieldGridMeta {
  /**
   * "planar": the server sends frames planar on `?layout=planar` (all of
   * channel 0, then channel 1, ...). Absent (a polvo before 3.8): frames
   * are interleaved, one point's bytes after another.
   */
  layout?: "planar";
  /** UTC ISO timestamps without seconds, one per frame. */
  times: string[];
  /** When the build finished; clients version frame URLs with it. */
  generatedAt: string;
}

/** Wind: 2 bytes a point, u (east) and v (north). */
export interface WindFieldMeta extends FieldMetaBase {
  /** Byte 0 = min, byte 255 = max (m/s). */
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
}

/**
 * Waves: 4 bytes a point, u and v of the unit direction they travel TO
 * (bytes 0..254 → -1..1), height and mean period.
 */
export interface SwellFieldMeta extends FieldMetaBase {
  bytesPerPoint: number;
  /** Height byte meaning "no data" (land, ice). */
  noData: number;
  /** Height bytes 0..254 → 0..heightMax (m). */
  heightMax: number;
  /** Period bytes 0..254 → 0..periodMax (s). */
  periodMax: number;
}
