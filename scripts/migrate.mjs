// Applies db/schema.sql to the database in DATABASE_URL_UNPOOLED (or DATABASE_URL).
// Usage: npm run db:migrate   (reads .env.local via node --env-file)
import { readFileSync } from "node:fs";
import { Pool } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const sql = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const pool = new Pool({ connectionString: url });
await pool.query(sql);
await pool.end();
console.log("Schema applied.");
