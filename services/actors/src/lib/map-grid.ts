/**
 * `public.map_grid`: the shared places (`map_points`) summed per tile-grid
 * cell, levels 0..{@link GRID_MAX_LEVEL} (mapperf P1, ruling L2).
 *
 * A level-`z` cell is the tile grid's cell at zoom `z`: `2^(z+3)` cells
 * across the Web Mercator world (8 × 8 per tile, `CLUSTER_CELL`), `gx` from
 * the west and `gy` from the north. `sx` and `sy` are sums of EPSG:3857
 * coordinates, so a cell's mean is `sx / n`. `bestId` is the cell's winner by
 * the tile's tie-break (rating desc nulls last, rating_count desc, name, id).
 *
 * STUB: the lead's seam for the mapperf build. The `grid` stream builds it.
 */
import type { MapBounds } from "@cellar-assistant/contracts";
import { CLUSTER_MAX_ZOOM } from "@cellar-assistant/contracts";
import type { SQL } from "@cellar-assistant/db/orm";
import type { DbOrTx } from "./db.ts";

export const GRID_MAX_LEVEL = CLUSTER_MAX_ZOOM;

export type GridCell = {
  readonly gx: number;
  readonly gy: number;
  readonly n: number;
  readonly sx: number;
  readonly sy: number;
  readonly bestId: string;
};

const notBuilt = (): never => {
  throw new Error("map-grid: not built yet (mapperf stream grid)");
};

/** Cells at `level` with gx in [gx0, gx1) and gy in [gy0, gy1). */
export const gridCells = async (
  _db: DbOrTx,
  _level: number,
  _gx0: number,
  _gx1: number,
  _gy0: number,
  _gy1: number,
): Promise<readonly GridCell[]> => notBuilt();

/** Exactly how many shared places (map_points) lie in the half-open box. */
export const gridCount = async (
  _db: DbOrTx,
  _bounds: MapBounds,
): Promise<number> => notBuilt();

/** The cells as a SQL subquery (gx, gy, n, sx, sy, best_id). */
export const gridCellsSql = (
  _level: SQL,
  _gx0: SQL,
  _gx1: SQL,
  _gy0: SQL,
  _gy1: SQL,
): SQL => notBuilt();
