/**
 * The email someone tried to sign up with that already has an account, on its
 * way to the sign-in form (START-4). Held in memory for the one in-app
 * navigation and read once: an address never goes in a URL or in storage.
 */
let carried: string | null = null;

export const carryEmail = (email: string): void => {
  carried = email;
};

export const takeCarriedEmail = (): string | null => {
  const email = carried;
  carried = null;
  return email;
};
