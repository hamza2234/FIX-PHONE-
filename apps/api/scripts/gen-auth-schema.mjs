// Generates the D1 migration for better-auth's own tables from the auth options,
// so the schema always matches the installed better-auth version.
import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
import { NodeSqliteDialect } from "@better-auth/kysely-adapter/node-sqlite-dialect";
import { getMigrations } from "better-auth/db/migration";
import { admin, bearer, jwt } from "better-auth/plugins";


const options = {
  database: new NodeSqliteDialect({ database: new DatabaseSync(":memory:") }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  session: {
    additionalFields: {
      deviceId: { type: "string", required: false, input: true },
    },
  },
  plugins: [admin(), bearer(), jwt()],
};

const { compileMigrations, schemaProblems } = await getMigrations(options, {
  throwOnUnsafe: false,
});
const sql = (await compileMigrations()).trim();

if (schemaProblems?.length) {
  console.error("schema problems:", schemaProblems);
}

writeFileSync(new URL("../migrations/0003_better_auth.sql", import.meta.url), `${sql}\n`);
console.log(sql.split("\n").slice(0, 12).join("\n"));
console.log(`... ${sql.split("\n").length} lines`);
