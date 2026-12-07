import { MeAvatar } from "@/components/app/TabBar";

/**
 * Me on the map's phone root (RA-18 (1), L41): the canvas has no header, so
 * the avatar floats at its top right, over the map, where every other tab
 * root closes its header with it. The rail carries Me from `md` up.
 */
export function MapMeAvatar() {
  return (
    <MeAvatar className="absolute top-2 right-2 z-[12] rounded-full bg-surface-1/90 shadow-md md:hidden" />
  );
}
