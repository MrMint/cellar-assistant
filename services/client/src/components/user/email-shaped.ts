/**
 * The shape the actor host refuses as a name (`isEmailShaped` in
 * `services/actors/src/auth/display-name.ts`), checked in the forms only so
 * they can say why.
 */
export const EMAIL_SHAPED = /[^\s@]+@[^\s@]+\.[^\s@]+/;
