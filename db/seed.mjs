// WARNING: drops and recreates every table, then loads the dataset.
import { readFileSync } from "node:fs";
import pg from "pg";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query("begin");
await db.query(read("schema.sql"));
for (const table of ["restaurants", "dishes"]) {
  // Column names equal the JSON keys, so Postgres maps them itself.
  await db.query(`insert into ${table} select * from json_populate_recordset(null::${table}, $1)`,
    [read(`../data/${table}.json`)]);
  const { rows } = await db.query(`select count(*) from ${table}`);
  console.log(table, rows[0].count);
}
await db.query("commit");
await db.end();
