import path from "path";
import { existsSync, readFileSync } from "fs";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "../src/db/schema";

/**
 * Импортирует партию работ из манифеста в БД (манифест готовит
 * scripts/prepare-artwork-images.ts).
 *
 * - Идемпотентен: пропускает работы, у которых уже есть такой slug или такое
 *   название, поэтому повторный запуск безопасен.
 * - Пишет в одной транзакции и увеличивает settings.revision, чтобы открытые
 *   формы админки не перезаписали только что добавленные работы.
 *
 * Запуск: npm run db:import -- --manifest data/import/qalib-artworks.json [--dry]
 *         npm run db:import -- --manifest ... --artist <slug-или-имя>
 */

type Localized = { en: string; az: string };

interface BatchArtwork {
  sourceFile?: string;
  slug: string;
  title: string;
  medium: Localized;
  dimensions: string;
  widthCm: number;
  heightCm: number;
  image: string;
  availability: "Available" | "Reserved" | "Private collection";
  description: Localized;
  year: string;
  priceAzn: number | null;
  displayed: boolean;
  tondo: boolean;
}

interface Batch {
  artist: { slug: string; name: string };
  artworks: BatchArtwork[];
}

const AVAILABILITY = ["Available", "Reserved", "Private collection"] as const;

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

function validateArtwork(item: BatchArtwork, index: number): string[] {
  const issues: string[] = [];
  const at = `artworks[${index}]`;
  if (!item?.slug) issues.push(`${at}.slug is required`);
  if (!item?.title?.trim()) issues.push(`${at}.title is required`);
  if (!item?.medium?.en?.trim()) issues.push(`${at}.medium.en is required`);
  if (!item?.image?.startsWith("/uploads/")) issues.push(`${at}.image must start with /uploads/`);
  if (!Number.isFinite(item?.widthCm) || item.widthCm <= 0) issues.push(`${at}.widthCm must be > 0`);
  if (!Number.isFinite(item?.heightCm) || item.heightCm <= 0) issues.push(`${at}.heightCm must be > 0`);
  if (!AVAILABILITY.includes(item?.availability)) issues.push(`${at}.availability is invalid`);
  return issues;
}

function resolveDatabasePath(): string {
  const url = process.env.DATABASE_URL ?? "data/room.db";
  return path.resolve(process.cwd(), url.replace(/^file:/, ""));
}

function main() {
  const manifestPath = path.resolve(
    process.cwd(),
    argValue("manifest") ?? "data/import/qalib-artworks.json"
  );
  const dryRun = process.argv.includes("--dry");
  const artistArg = argValue("artist");

  if (!existsSync(manifestPath)) throw new Error(`Manifest not found: ${manifestPath}`);
  const batch: Batch = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(batch.artworks) || batch.artworks.length === 0) {
    throw new Error("Manifest contains no artworks.");
  }

  const databasePath = resolveDatabasePath();
  if (!existsSync(databasePath)) throw new Error(`Database not found: ${databasePath}`);

  const sqlite = new Database(databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });

  try {
    const artists = db.select().from(schema.artists).all();
    const wanted = (artistArg ?? batch.artist.slug ?? "").trim();
    const wantedName = (batch.artist.name ?? "").trim().toLowerCase();

    const artist =
      artists.find((row) => row.slug === wanted) ??
      (wanted ? artists.find((row) => row.slug.toLowerCase() === wanted.toLowerCase()) : undefined) ??
      (wantedName ? artists.find((row) => row.name.toLowerCase() === wantedName) : undefined);

    if (!artist) {
      throw new Error(
        `Artist not found (looked for slug "${wanted}" / name "${batch.artist.name}"). ` +
          `Pass --artist <slug|name>. Known artists: ${artists
            .map((row) => `${row.slug} (${row.name})`)
            .join(", ")}`
      );
    }

    const issues = batch.artworks.flatMap((item, index) => validateArtwork(item, index));
    if (issues.length > 0) {
      throw new Error(`Manifest validation failed:\n  - ${issues.join("\n  - ")}`);
    }

    const existing = db
      .select({ slug: schema.artworks.slug, title: schema.artworks.title })
      .from(schema.artworks)
      .all();
    const existingSlugs = new Set(existing.map((row) => row.slug));
    const existingTitles = new Set(existing.map((row) => row.title.trim().toLowerCase()));

    const toInsert = batch.artworks.filter((item) => {
      const title = item.title.trim();
      if (existingSlugs.has(item.slug)) {
        console.log(`skip  ${title} — slug already in database`);
        return false;
      }
      if (existingTitles.has(title.toLowerCase())) {
        console.log(`skip  ${title} — title already in database`);
        return false;
      }
      return true;
    });

    console.log(`\nArtist: ${artist.name} (${artist.slug})`);
    console.log(`Manifest: ${path.relative(process.cwd(), manifestPath)}`);
    console.log(`To insert: ${toInsert.length} of ${batch.artworks.length}`);

    if (toInsert.length === 0) {
      console.log("Nothing to do — this batch is already imported.");
      return;
    }

    const [settingsRow] = db.select().from(schema.settings).limit(1).all();
    const currentRevision = settingsRow?.revision ?? 0;

    if (dryRun) {
      for (const item of toInsert) {
        console.log(
          `  + ${item.title} — ${item.medium.en} — ${item.dimensions} — ${item.priceAzn} AZN — ${item.image}`
        );
      }
      console.log(`\nDry run: nothing written. Revision would become ${currentRevision + 1}.`);
      return;
    }

    // Consistent pre-write snapshot (VACUUM INTO ignores WAL state of the live DB).
    const backupDir = path.resolve(process.cwd(), "data");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const backupPath = path.join(backupDir, `room.before-import-${stamp}.db`);
    sqlite.exec(`VACUUM INTO '${backupPath.replace(/\\/g, "/")}'`);
    console.log(`Backup: ${path.relative(process.cwd(), backupPath)}`);

    db.transaction((tx) => {
      for (const item of toInsert) {
        tx.insert(schema.artworks)
          .values({
            slug: item.slug,
            title: item.title.trim(),
            artistSlug: artist.slug,
            year: item.year ?? "",
            medium: JSON.stringify({ en: item.medium.en ?? "", az: item.medium.az ?? "" }),
            dimensions: item.dimensions,
            widthCm: item.widthCm,
            heightCm: item.heightCm,
            image: item.image,
            availability: item.availability,
            description: JSON.stringify({
              en: item.description?.en ?? "",
              az: item.description?.az ?? "",
            }),
            priceAzn: item.priceAzn ?? null,
            displayed: item.displayed ?? false,
            tondo: item.tondo ?? false,
            addedAt: new Date().toISOString(),
          })
          .run();
      }
      if (settingsRow) {
        tx.update(schema.settings).set({ revision: currentRevision + 1 }).run();
      }
    });

    for (const item of toInsert) console.log(`added ${item.title} (${item.slug})`);
    console.log(
      `\nInserted ${toInsert.length} artworks. Revision: ${currentRevision} -> ${currentRevision + 1}`
    );
  } finally {
    sqlite.close();
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

