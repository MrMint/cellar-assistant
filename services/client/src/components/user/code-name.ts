/**
 * The name the server gives an account that came with none
 * (`services/actors/src/auth/display-name.ts`): fine as a label, not a name
 * to greet anyone by (START-9).
 */
const CODE_NAME = /^member-[0-9a-f]{6}$/;

export const isCodeName = (name: string | null | undefined): boolean =>
  typeof name === "string" && CODE_NAME.test(name);
