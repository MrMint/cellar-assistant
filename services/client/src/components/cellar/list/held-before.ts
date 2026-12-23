"use client";

import { createContext, useContext } from "react";

const HeldBeforeContext = createContext(false);

/** This list has had bottles in it since it was opened (R-451). */
export const HeldBeforeProvider = HeldBeforeContext.Provider;

/** An empty list's title: "yet" only where nothing has ever been. */
export const useEmptyTitle = (title: string): string =>
  useContext(HeldBeforeContext) ? title.replace(" yet", "") : title;
