import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignUpApiClient } from "@/components/auth/SignUpApiClient";
import { readPasswordMode } from "@/lib/auth/password-mode";
import { getOptionalServerUser } from "@/utilities/auth-server";
import { HOME_PATH, sanitizeReturnTo } from "@/utilities/sanitize-return-to";

export const metadata: Metadata = { title: "Sign up" };

/**
 * D2: better-auth sign-up. See `sign-in/page.tsx`.
 *
 * Takes the same `returnTo` as sign-in (D19): a viewer sent to `/sign-in` from
 * a shared link who signs up instead — by password or through a provider —
 * still ends up on that link.
 */
async function SignUpContent({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { returnTo: rawReturnTo } = await searchParams;
  const returnTo = sanitizeReturnTo(rawReturnTo);

  const user = await getOptionalServerUser();
  if (user) {
    redirect(returnTo ?? HOME_PATH);
  }

  return (
    <SignUpApiClient returnTo={returnTo} passwordMode={readPasswordMode()} />
  );
}

/** Request-time from the top, so it streams behind Suspense (Cache Components). */
export default function SignUp(props: Parameters<typeof SignUpContent>[0]) {
  return (
    <Suspense fallback={null}>
      <SignUpContent {...props} />
    </Suspense>
  );
}
