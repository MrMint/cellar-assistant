import { redirect } from "next/navigation";

/**
 * `/top-rated` (FR-6, WALK-B-19): Top rated is `/rankings`, pinned in Lists.
 * The old name stays a way in, so a typed or remembered link lands there
 * rather than on the not-found page.
 */
export default function TopRatedPage(): never {
  redirect("/rankings");
}
