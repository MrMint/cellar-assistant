"use client";

/**
 * Sign-up against **better-auth**. See `SignInApiClient` for the mechanism —
 * this is the same shape with one call.
 *
 * better-auth signs the new user in as part of `sign-up/email`, so there is no
 * second call and no "check your email" state to model here — A6 leaves email
 * verification off in development.
 */

import { type FormEvent, type ReactNode, useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { EMAIL_SHAPED } from "@/components/user/email-shaped";
import { PressLink } from "@/components/user/PressLink";
import { usePurgeUserCachesOnMount } from "@/hooks/usePurgeUserCachesOnMount";
import {
  authClient,
  isEmailTaken,
  type SignUpEmailInput,
  useAuthAction,
} from "@/lib/api/auth-client";
import type { PasswordMode } from "@/lib/auth/password-mode";
import { feedback } from "@/lib/feedback";
import { HOME_PATH, withReturnTo } from "@/utilities/sanitize-return-to";
import {
  AuthBack,
  AuthError,
  AuthField,
  AuthPage,
  AuthPanel,
  WordDivider,
} from "./AuthCard";
import { carryEmail } from "./carried-email";
import { formText } from "./form-text";
import { SocialButtons, useSocialSignIn } from "./SocialButtons";
import { useLanding } from "./useLanding";

/** "Have an account? Sign in", under both versions of the form. */
function SignInInstead({ returnTo }: { returnTo?: string }) {
  return (
    <p className="t-body m-0 text-center text-ink-2">
      Have an account?{" "}
      <PressLink
        href={withReturnTo("/sign-in", returnTo)}
        underline="always"
        className="font-semibold text-act-ink"
      >
        Sign in
      </PressLink>
    </p>
  );
}

/** Back, the title, then the providers: the head of both versions. */
function SignUpHead({ returnTo, busy }: { returnTo?: string; busy?: boolean }) {
  const { ssoError, redirectingTo, start } = useSocialSignIn(
    returnTo ?? HOME_PATH,
  );
  return (
    <>
      <AuthBack
        href={withReturnTo("/sign-in", returnTo)}
        title="Create an account"
      />
      <div className="flex flex-col gap-2">
        <SocialButtons
          busy={busy === true || redirectingTo !== null}
          redirectingTo={redirectingTo}
          ssoError={ssoError}
          onSelect={(provider) => void start(provider)}
        />
      </div>
    </>
  );
}

/**
 * The actor host's floor — `minPasswordLength: 9` in
 * `services/actors/src/auth/auth.ts`. Saying so beats a round trip that fails. It said 8
 * (better-auth's own default), so an eight-character password passed here and
 * was refused there.
 */
const MIN_PASSWORD_LENGTH = 9;

/** The server's own limit; a longer name is cut there, so say so here. */
const MAX_NAME = 200;

/**
 * With `AUTH_PASSWORD_MODE` anything but `enabled`, the actor host refuses
 * `/sign-up/email`, so the page offers the social buttons instead: better-auth
 * creates the account on a new user's first social sign-in.
 */
export function SignUpApiClient({
  returnTo,
  passwordMode = "enabled",
}: {
  /** Already sanitised by the page; where the viewer was going (D19). */
  returnTo?: string;
  passwordMode?: PasswordMode;
}) {
  usePurgeUserCachesOnMount();
  if (passwordMode !== "enabled") return <SocialSignUp returnTo={returnTo} />;
  return <PasswordSignUp returnTo={returnTo} />;
}

function SocialSignUp({ returnTo }: { returnTo?: string }) {
  return (
    <AuthPage>
      <AuthPanel>
        <SignUpHead returnTo={returnTo} />
        <WordDivider />
        <SignInInstead returnTo={returnTo} />
      </AuthPanel>
    </AuthPage>
  );
}

type SignUpField = "name" | "email" | "password";
/** What to say, and the field it is about; none for a call that failed. */
type SignUpError = { field: SignUpField | null; message: string };

/** The field a refusal is about, by better-auth's code (START-5). */
const fieldOf = (code: string | undefined): SignUpField | null =>
  isEmailTaken(code) || code === "INVALID_EMAIL"
    ? "email"
    : code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG"
      ? "password"
      : null;

/** Sign up; an email that has an account is kept for the sign-in form. */
const signUp = async (input: SignUpEmailInput) => {
  const result = await authClient.signUp.email(input);
  if (isEmailTaken(result.error?.code)) carryEmail(input.email);
  return result;
};

function PasswordSignUp({ returnTo }: { returnTo?: string }) {
  const destination = returnTo ?? HOME_PATH;
  const { land, landing } = useLanding(destination);
  const [localError, setLocalError] = useState<SignUpError | null>(null);
  const { run, pending: requesting, error } = useAuthAction(signUp);
  // Through the request and on until the next page commits (X01).
  const pending = requesting || landing;

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setLocalError(null);
      const form = new FormData(event.currentTarget);
      const password = formText(form, "password");
      if (password.length < MIN_PASSWORD_LENGTH) {
        feedback("refuse");
        setLocalError({
          field: "password",
          message: `Needs ${MIN_PASSWORD_LENGTH} or more characters`,
        });
        return;
      }
      const email = formText(form, "email");
      const name = formText(form, "name").trim();
      if (EMAIL_SHAPED.test(name) || name.length > MAX_NAME) {
        feedback("refuse");
        setLocalError({
          field: "name",
          message:
            name.length > MAX_NAME
              ? `Keep it to ${MAX_NAME} characters`
              : "Anyone using the app can see your name, so it can't be an email",
        });
        return;
      }
      // Blank stays blank: the server gives a neutral handle. It used to send
      // the email here, which made every such address public (W4 security F2).
      await run({ email, password, name }, land);
    },
    [run, land],
  );

  const shown: SignUpError | null =
    localError ??
    (error === null
      ? null
      : { field: fieldOf(error.code), message: error.message });
  const on = (field: SignUpField): { invalid: boolean; message: ReactNode } => {
    const invalid = shown?.field === field;
    return { invalid, message: invalid ? shown.message : null };
  };
  const taken = localError === null && isEmailTaken(error?.code);

  return (
    <AuthPage>
      <AuthPanel>
        <SignUpHead returnTo={returnTo} busy={pending} />
        <WordDivider>or</WordDivider>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <AuthField
            id="sign-up-name"
            label="Name"
            optional
            name="name"
            autoComplete="nickname"
            disabled={pending}
            {...on("name")}
            description="Anyone using the app can see this, never your email"
          />
          <AuthField
            id="sign-up-email"
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            required
            {...on("email")}
            {...(taken && {
              message: (
                <>
                  You already have an account.{" "}
                  <PressLink
                    href={withReturnTo("/sign-in", returnTo)}
                    underline="always"
                    className="font-semibold text-act-ink"
                  >
                    Sign in
                  </PressLink>
                </>
              ),
            })}
            disabled={pending}
          />
          <AuthField
            id="sign-up-password"
            label="Password"
            type="password"
            name="password"
            autoComplete="new-password"
            required
            {...on("password")}
            description={`${MIN_PASSWORD_LENGTH} or more characters`}
            disabled={pending}
          />
          {shown !== null && shown.field === null && (
            <AuthError>{shown.message}</AuthError>
          )}
          <Button
            type="submit"
            disabled={pending}
            aria-busy={pending || undefined}
            className="mt-1"
          >
            {pending && <Spinner aria-hidden />}
            Create account
          </Button>
        </form>
        <SignInInstead returnTo={returnTo} />
      </AuthPanel>
    </AuthPage>
  );
}
