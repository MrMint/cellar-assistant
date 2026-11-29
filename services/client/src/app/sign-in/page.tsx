import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignInApiClient } from "@/components/auth/SignInApiClient";
import { readPasswordMode } from "@/lib/auth/password-mode";
import { getOptionalServerUser } from "@/utilities/auth-server";
import { HOME_PATH, sanitizeReturnTo } from "@/utilities/sanitize-return-to";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Sign-in against **better-auth** (`SignInApiClient`).
 *
 * A viewer who already has a session is redirected away rather than shown a
 * form: signing in a second time would mint a second session row for no reason,
 * and `returnTo` is where they were actually trying to go.
 */
async function SignInContent({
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
    <SignInApiClient returnTo={returnTo} passwordMode={readPasswordMode()} />
  );
}

/** Request-time from the top, so it streams behind Suspense (Cache Components). */
export default function SignIn(props: Parameters<typeof SignInContent>[0]) {
  return (
    <Suspense fallback={null}>
      <SignInContent {...props} />
    </Suspense>
  );
}
