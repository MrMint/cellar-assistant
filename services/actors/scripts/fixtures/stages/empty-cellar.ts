/**
 * Stage `empty-cellar` (boards-cast plan, MC-stage): one named, empty cellar on the main account
 * (test@test.com), for the cellar's empty state. `--name <name>` picks the name; a cellar of that
 * name already there is kept. Every write is through the API.
 */
import { gql, run } from "../lib/api.ts";
import { one, runStage, sql, userIdFor } from "../lib/db.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "empty-cellar",
  line: "adds one named empty cellar to test@test.com (--name, default “Gift Closet”)",
  users: [{ key: "me", email: "test@test.com" }],
} as const satisfies StageInfo;

const CREATE_CELLAR = gql`
  mutation FixtureCreateCellar($input: CreateCellarInput!) {
    createCellar(input: $input) {
      __typename
      ... on Cellar { id }
      ... on Error { message }
    }
  }
`;

async function main(): Promise<void> {
  const i = process.argv.indexOf("--name");
  const name = (i >= 0 ? process.argv[i + 1] : undefined) ?? "Gift Closet";
  const email = "test@test.com";
  const me = await userIdFor(email, "run `bun run dev:seed` first");
  const found = await one<{ id: string }>(
    sql`select id from cellars where created_by_id = ${me}::uuid and name = ${name} limit 1`,
  );
  if (found !== undefined) {
    console.log(`[empty-cellar] “${name}” already there`);
    return;
  }
  await run(
    email,
    CREATE_CELLAR,
    { input: { name, privacy: "PRIVATE" } },
    "Cellar",
  );
  console.log(`[empty-cellar] created “${name}”`);
}

if (import.meta.main) await runStage("empty-cellar", main);
