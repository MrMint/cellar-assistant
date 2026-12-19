/**
 * A text field's value from a submitted form; "" when it is missing. A
 * FormData entry can also be a File, which has no text here.
 */
export const formText = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};
