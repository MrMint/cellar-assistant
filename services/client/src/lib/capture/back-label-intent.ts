"use client";

import { createContext, useContext } from "react";

/**
 * True on the first bottle run of an `/add` opened with `back=1` and a draft
 * to resume: the flow opens its back-label camera once the form shows.
 */
export const BackLabelIntent = createContext(false);

export const useOpenBackLabel = (): boolean => useContext(BackLabelIntent);
