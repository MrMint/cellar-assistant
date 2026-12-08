import type { Metadata } from "next";
import { CellarsIndex } from "./CellarsIndex";

export const metadata: Metadata = { title: "Cellars" };

/** `/cellars` — the Cellars index (`CellarsIndex`). */
export default function CellarsPage() {
  return <CellarsIndex />;
}
