/**
 * A test-only evaluator for the MapLibre expressions the places layers use
 * (`places-layers.ts`, `pin-art.ts`). MapLibre's own evaluator lives in
 * `@maplibre/maplibre-gl-style-spec`, which the client does not depend on
 * directly, and `maplibre-gl` needs a browser. This covers the operators we
 * write, with the spec's semantics, and throws on any other, so a new
 * operator fails a test rather than passing untested.
 */
type Props = Readonly<Record<string, unknown>>;
type State = Readonly<Record<string, unknown>>;

const asText = (value: unknown): string =>
  value === null || value === undefined
    ? ""
    : typeof value === "string"
      ? value
      : // eslint-disable-next-line @typescript-eslint/no-base-to-string -- test-only evaluator; the places layers' expressions only hand it numbers and booleans here, which String() writes as MapLibre's to-string does
        String(value);

export function evaluateStyle(
  spec: unknown,
  props: Props,
  state: State = {},
): unknown {
  if (!Array.isArray(spec)) return spec;
  const [op, ...args] = spec as [string, ...unknown[]];
  const ev = (arg: unknown) => evaluateStyle(arg, props, state);
  switch (op) {
    case "literal":
      return args[0];
    case "get":
      return props[String(args[0])] ?? null;
    case "has":
      return Object.hasOwn(props, String(args[0]));
    case "feature-state":
      return state[String(args[0])] ?? null;
    case "boolean": {
      for (const arg of args) {
        const value = ev(arg);
        if (typeof value === "boolean") return value;
      }
      throw new Error("boolean: no boolean");
    }
    case "coalesce": {
      for (const arg of args) {
        const value = ev(arg);
        if (value !== null && value !== undefined) return value;
      }
      return null;
    }
    case "case": {
      for (let i = 0; i + 1 < args.length; i += 2) {
        if (ev(args[i]) === true) return ev(args[i + 1]);
      }
      return ev(args[args.length - 1]);
    }
    case "match": {
      const input = ev(args[0]);
      for (let i = 1; i + 1 < args.length; i += 2) {
        const labels = args[i];
        const hit = Array.isArray(labels)
          ? labels.includes(input)
          : labels === input;
        if (hit) return ev(args[i + 1]);
      }
      return ev(args[args.length - 1]);
    }
    case "concat":
      return args.map((arg) => asText(ev(arg))).join("");
    case "format":
      // Sections alternate with their options objects: the text alone.
      return args
        .filter((_, i) => i % 2 === 0)
        .map((arg) => asText(ev(arg)))
        .join("");
    case "to-string":
      return asText(ev(args[0]));
    case "length": {
      const value = ev(args[0]);
      return Array.isArray(value) ? value.length : asText(value).length;
    }
    case "downcase":
      return asText(ev(args[0])).toLowerCase();
    case "index-of":
      return asText(ev(args[1])).indexOf(asText(ev(args[0])));
    case "in": {
      const needle = ev(args[0]);
      const haystack = ev(args[1]);
      return Array.isArray(haystack)
        ? haystack.includes(needle)
        : asText(haystack).includes(asText(needle));
    }
    case "all":
      return args.every((arg) => ev(arg) === true);
    case "any":
      return args.some((arg) => ev(arg) === true);
    case "==":
      return ev(args[0]) === ev(args[1]);
    case ">=":
      return Number(ev(args[0])) >= Number(ev(args[1]));
    case "+":
      return args.reduce((sum: number, arg) => sum + Number(ev(arg)), 0);
    case "*":
      return args.reduce(
        (product: number, arg) => product * Number(ev(arg)),
        1,
      );
    case "-":
      return Number(ev(args[0])) - Number(ev(args[1]));
    default:
      throw new Error(`style-eval: unsupported operator ${op}`);
  }
}
