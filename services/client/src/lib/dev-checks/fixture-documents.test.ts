/**
 * Every GraphQL document under `services/actors/scripts/fixtures/` is valid
 * against `packages/schema/schema.graphql`, offline (H-3) — as
 * `demo-seed-documents.test.ts` does for the demo seed.
 *
 * The fixture stages and `export-cast.ts` send raw strings, so nothing else
 * type-checks them, and a renamed field would surface only when someone next
 * applies a fixture. Their documents are the `gql`-tagged templates; a
 * `${…}` in one may name a module-level `const` of the same file whose value
 * is a string, a number or another such template (a shared selection, a page
 * size), and is resolved here. Any other substitution fails the test, since
 * it could not be checked.
 *
 *   bun run --filter @cellar-assistant/client test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSchema, parse, validate } from "graphql";
import ts from "typescript";

const FIXTURES = fileURLToPath(
  new URL("../../../../../services/actors/scripts/fixtures/", import.meta.url),
);
const SCHEMA_PATH = fileURLToPath(
  new URL("../../../../../packages/schema/schema.graphql", import.meta.url),
);

type Harvested = { where: string; text: string };

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return sources(p);
    return d.name.endsWith(".ts") && !d.name.endsWith(".test.ts") ? [p] : [];
  });

const harvestFile = (path: string): Harvested[] => {
  const name = relative(FIXTURES, path);
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.TS,
  );
  const lineOf = (n: ts.Node) =>
    source.getLineAndCharacterOfPosition(n.getStart()).line + 1;

  // Module-level `const X = …` initialisers, by name.
  const consts = new Map<string, ts.Expression>();
  for (const st of source.statements) {
    if (!ts.isVariableStatement(st)) continue;
    if (!(st.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.initializer)
        consts.set(d.name.text, d.initializer);
    }
  }

  const textOf = (e: ts.Expression, seen: string[]): string => {
    if (ts.isTaggedTemplateExpression(e)) return textOf(e.template, seen);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))
      return e.text;
    if (ts.isNumericLiteral(e)) return e.text;
    if (ts.isTemplateExpression(e)) {
      let out = e.head.text;
      for (const span of e.templateSpans) {
        out += textOf(span.expression, seen) + span.literal.text;
      }
      return out;
    }
    if (ts.isIdentifier(e)) {
      const init = consts.get(e.text);
      assert.ok(
        init !== undefined && !seen.includes(e.text),
        `${name}:${lineOf(e)}: \${${e.text}} is not a module-level const string, so the document cannot be validated offline`,
      );
      return textOf(init, [...seen, e.text]);
    }
    assert.fail(
      `${name}:${lineOf(e)}: a gql substitution must name a module-level const`,
    );
  };

  const found: Harvested[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isTaggedTemplateExpression(node) &&
      ts.isIdentifier(node.tag) &&
      node.tag.text === "gql"
    ) {
      found.push({
        where: `${name}:${lineOf(node)}`,
        text: textOf(node, []),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

describe("fixture GraphQL documents", () => {
  const schema = buildSchema(readFileSync(SCHEMA_PATH, "utf8"));
  const documents = sources(FIXTURES).flatMap(harvestFile);

  test("the harvest finds the fixtures' documents", () => {
    // A rename of the `gql` tag, or a move of the directory, would otherwise
    // pass with nothing checked. export-cast.ts alone has eight.
    const castDocs = documents.filter((d) =>
      d.where.startsWith("export-cast.ts:"),
    );
    assert.ok(castDocs.length >= 8, `export-cast.ts: ${castDocs.length}`);
    assert.ok(documents.length >= 25, `found only ${documents.length}`);
  });

  for (const { where, text } of documents) {
    test(where, () => {
      const errors = validate(schema, parse(text)).map((e) => e.message);
      assert.deepEqual(errors, []);
    });
  }
});
