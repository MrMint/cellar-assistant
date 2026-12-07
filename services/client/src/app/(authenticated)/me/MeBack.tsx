import { AppBar } from "@/components/app/AppBar";

/**
 * `/me` is a pushed page on a phone (RA-18 (1), W-2): Back goes to the page it
 * was opened from, or Home on a cold open. From `md` up Me is a rail tab, a
 * root, and draws no Back.
 */
export function MeBack() {
  return <AppBar parent="/" className="md:hidden" />;
}
