import path from "path";
import { createHash } from "crypto";
import { existsSync, mkdirSync, readdirSync, unlinkSync } from "fs";
import { promises as fs } from "fs";
import sharp from "sharp";

/**
 * Готовит кадры фона hero из папки take/: 2560×1706 (3:2, как у прежних
 * ассетов) → webp с контент-хешем в имени (`hero-1.<hash>.webp`), чтобы
 * 30-дневный кеш nginx/браузера не отдавал старую версию после замены фото.
 *
 * Порядок в SOURCES = порядок кадров в слайдшоу на главной.
 * Запуск: npm run hero:prepare
 */

const TAKE_DIR = path.resolve(process.cwd(), "take");
const OUT_DIR = path.resolve(process.cwd(), "public", "assets", "hero");

const WIDTH = 2560;
const HEIGHT = 1706;
const MAX_BYTES = 200 * 1024;
const QUALITY_LADDER = [78, 70, 62, 54];
const ASSET_RE = /^hero-\d+\.[0-9a-f]{8}\.webp$/;

/** brightness < 1 — притемнить, > 1 — поднять яркость (тёмные кадры). */
const SOURCES: { file: string; brightness: number }[] = [
  { file: "IMG_0559.JPG.jpeg", brightness: 1 },
  { file: "IMG_0667.JPG.jpeg", brightness: 1.1 },
  { file: "IMG_0672.JPG.jpeg", brightness: 1 },
  { file: "IMG_0677.JPG.jpeg", brightness: 1 },
];

async function convert(sourceFile: string, brightness: number): Promise<Buffer> {
  const input = await fs.readFile(path.join(TAKE_DIR, sourceFile));

  for (const quality of QUALITY_LADDER) {
    let pipeline = sharp(input).rotate();
    if (brightness !== 1) pipeline = pipeline.modulate({ brightness });
    const output = await pipeline
      .resize({
        width: WIDTH,
        height: HEIGHT,
        fit: "cover",
        position: "centre",
        withoutEnlargement: true,
      })
      .webp({ quality, effort: 6 })
      .toBuffer();

    if (output.length <= MAX_BYTES) {
      if (quality !== QUALITY_LADDER[0]) console.log(`  (quality lowered to ${quality})`);
      return output;
    }
  }

  throw new Error(`${sourceFile} cannot be compressed below ${MAX_BYTES / 1024}KB.`);
}

async function main() {
  if (!existsSync(TAKE_DIR)) throw new Error(`Source folder not found: ${TAKE_DIR}`);
  mkdirSync(OUT_DIR, { recursive: true });

  const written: string[] = [];

  for (const [index, source] of SOURCES.entries()) {
    const sourcePath = path.join(TAKE_DIR, source.file);
    if (!existsSync(sourcePath)) throw new Error(`Missing source image: ${sourcePath}`);

    const output = await convert(source.file, source.brightness);
    const meta = await sharp(output).metadata();
    if (meta.width !== WIDTH || meta.height !== HEIGHT) {
      throw new Error(`Unexpected output size ${meta.width}x${meta.height} for ${source.file}`);
    }

    const hash = createHash("sha1").update(output).digest("hex").slice(0, 8);
    const name = `hero-${index + 1}.${hash}.webp`;
    await fs.writeFile(path.join(OUT_DIR, name), output);
    written.push(name);
    console.log(`${name.padEnd(26)} ${(output.length / 1024).toFixed(0)}KB  <- ${source.file}`);
  }

  // Удаляем кадры прошлых версий (в т.ч. hero-1.<old-hash>.webp).
  for (const existing of readdirSync(OUT_DIR)) {
    if (!ASSET_RE.test(existing) || written.includes(existing)) continue;
    unlinkSync(path.join(OUT_DIR, existing));
    console.log(`removed stale asset ${existing}`);
  }

  console.log(`\nHero assets ready (${written.length}). Order:`);
  written.forEach((name, i) => console.log(`  ${i + 1}. /assets/hero/${name}`));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
