"use client";

import { formatDistanceIn } from "./distance";
import { useUnits, useUnitsKnown } from "./units";

/**
 * A distance in this device's units, for a row a server component builds
 * (search's places, F-158): "Here" inside `hereWithin` metres. Its space is
 * held, unseen, until the units are known (START-26).
 */
export function DistanceText({
  metres,
  hereWithin,
}: {
  metres: number;
  hereWithin?: number;
}) {
  const [units] = useUnits();
  const known = useUnitsKnown();
  if (hereWithin !== undefined && metres < hereWithin) return "Here";
  return (
    <span className={known ? undefined : "invisible"}>
      {formatDistanceIn(metres, units)}
    </span>
  );
}
