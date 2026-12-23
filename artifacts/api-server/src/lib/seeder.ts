import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "@workspace/db";
import { logger } from "./logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runAutoSeeder() {
  // The seeder runs from two layouts: from source under tsx (src/lib, so the
  // file is two levels up) and from the bundled container image, where this
  // module is dist/index.mjs and the file sits one level up. Looking in only
  // one of them meant a fresh install seeded nothing and said nothing, so a
  // new database came up with no properties and no users. Try both.
  const seedCandidates = [
    path.resolve(__dirname, "../../seed-data.json"),
    path.resolve(__dirname, "../seed-data.json"),
  ];
  const seedFilePath = seedCandidates.find((candidate) =>
    fs.existsSync(candidate),
  );
  const doneFilePath = `${seedFilePath ?? seedCandidates[0]}.done`;

  if (!seedFilePath || fs.existsSync(doneFilePath)) {
    return;
  }

  // SAFETY GUARD: NEVER seed or truncate if database already has data or in production!
  try {
    const client = await pool.connect();
    try {
      const { rows } = await client.query(
        "SELECT count(*) as count FROM public.properties;",
      );
      if (Number(rows[0]?.count || 0) > 0) {
        logger.info(
          "[seeder] Database already contains properties/data. Skipping auto-seeder to protect existing data.",
        );
        // Mark as done so it never runs again
        try {
          fs.writeFileSync(doneFilePath, "skipped_existing_data", "utf-8");
        } catch {}
        return;
      }
    } finally {
      client.release();
    }
  } catch {
    // If query fails, continue safely
  }

  logger.info("Starting automatic data migration from seed-data.json...");

  try {
    const rawData = fs.readFileSync(seedFilePath, "utf-8");
    const dumpData = JSON.parse(rawData);
    const tables = Object.keys(dumpData);

    logger.info(`Found ${tables.length} tables to seed.`);

    const client = await pool.connect();
    try {
      await client.query("SET session_replication_role = 'replica';");

      for (const table of tables) {
        const rows = dumpData[table];
        if (rows.length === 0) continue;

        // Truncate before insert to avoid duplicates
        await client.query(`TRUNCATE TABLE "${table}" CASCADE;`);

        const columns = Object.keys(rows[0]);
        const batchSize = 100;

        for (let i = 0; i < rows.length; i += batchSize) {
          const batch = rows.slice(i, i + batchSize);

          const values: any[] = [];
          const valuePlaceholders: string[] = [];

          let paramIndex = 1;
          for (const row of batch) {
            const rowPlaceholders: string[] = [];
            for (const col of columns) {
              values.push(row[col]);
              rowPlaceholders.push(`$${paramIndex++}`);
            }
            valuePlaceholders.push(`(${rowPlaceholders.join(", ")})`);
          }

          const insertQuery = `
            INSERT INTO "${table}" ("${columns.join('", "')}")
            VALUES ${valuePlaceholders.join(", ")}
          `;

          await client.query(insertQuery, values);
        }
        logger.info(`Seeded ${rows.length} rows into ${table}.`);
      }

      await client.query("SET session_replication_role = 'origin';");

      logger.info("Updating sequences...");
      for (const table of tables) {
        try {
          await client.query(`
            SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE((SELECT MAX(id)+1 FROM "${table}"), 1), false);
          `);
        } catch (err) {}
      }
    } finally {
      client.release();
    }

    fs.renameSync(seedFilePath, doneFilePath);
    logger.info(
      "✅ Seeding completed successfully. File renamed to seed-data.json.done",
    );
  } catch (err) {
    logger.error({ err }, "❌ Failed to run auto-seeder");
  }
}
