"use client";

import { SerwistProvider } from "@serwist/turbopack/react";

export default function SerwistClientProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // Serwist reloads the page on `online` unless told not to, which threw away
    // photos waiting to send and half-typed bottles (CAPTURE-3).
    <SerwistProvider swUrl="/serwist/sw.js" reloadOnOnline={false}>
      {children}
    </SerwistProvider>
  );
}
