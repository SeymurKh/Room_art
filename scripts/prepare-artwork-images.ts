import path from "path";
import { createHash } from "crypto";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "fs";
import { promises as fs } from "fs";
import sharp from "sharp";

/**
 * Готовит партию работ из папки take/: парсит метаданные из имени файла,
 * конвертирует картинки по тем же правилам, что и /api/upload (webp,
 * ≤2400px, ≤2MB), и пишет манифест для scripts/import-artworks.ts.
 *
 * Форматы имени файла:
 *   AZ: "<Название> <техника>, <WxH>sm, qiyməti <цена> manat.jpg"
 *   EN: "<Title>, <technique>, <WxH>, <price> azn.jpg"
 *
 * Запуск: npm run media:prepare -- --batch qalib [--force]
 *         npm run media:prepare -- --batch tural --artist-slug <slug> --artist-name "<name>"
 */

const TAKE_DIR = path.resolve(process.cwd(), "take");
const OUT_DIR = path.resolve(process.cwd(), "public", "uploads", "artworks");
const MANIFEST_DIR = path.resolve(process.cwd(), "data", "import");

const MAX_DIMENSION = 2400;
const MAX_OUTPUT_SIZE = 2 * 1024 * 1024;
const ATTEMPTS = [
  { dimension: MAX_DIMENSION, quality: 85 },
  { dimension: 2000, quality: 75 },
  { dimension: 1600, quality: 60 },
  { dimension: 1200, quality: 45 },
];

type Localized = { en: string; az: string };

/** AZ-техника из имени файла → пара EN/AZ для колонки medium. */
const TECHNIQUES: { pattern: RegExp; medium: Localized }[] = [
  {
    pattern: /^kətan\s*,\s*akril$/i,
    medium: { en: "Acrylic on canvas", az: "Kətan üzərində akril boya" },
  },
  {
    pattern: /^karton\s*,\s*qarışıq texnika$/i,
    medium: { en: "Mixed media on cardboard", az: "Karton üzərində qarışıq texnika" },
  },
  {
    pattern: /^kağız\s*,\s*akvarel$/i,
    medium: { en: "Watercolor on paper", az: "Kağız üzərində suluboya" },
  },
];

const FILE_RE =
  /^(.*?)\s*(kətan\s*,\s*akril|karton\s*,\s*qarışıq texnika|kağız\s*,\s*akvarel)\s*,?\s*(\d+)\s*[x×]\s*(\d+)\s*sm\s*,\s*qiyməti\s*(\d+)\s*manat/i;

/** EN-техника из имени файла → пара EN/AZ для колонки medium. */
const ENGLISH_TECHNIQUES: { pattern: RegExp; medium: Localized }[] = [
  {
    pattern: /^oil on canvas mounted on hardboard$/i,
    medium: { en: "Oil on canvas mounted on hardboard", az: "Kətan karton üzərində yağlı boya" },
  },
  {
    pattern: /^acrylic on canvas board$/i,
    medium: { en: "Acrylic on canvas board", az: "Kətan karton üzərində akril boya" },
  },
  {
    // "Oil canvas" — опечатка, встречается в исходных именах файлов.
    pattern: /^(?:oil on canvas|oil canvas)$/i,
    medium: { en: "Oil on canvas", az: "Kətan üzərində yağlı boya" },
  },
  {
    pattern: /^acrylic on canvas$/i,
    medium: { en: "Acrylic on canvas", az: "Kətan üzərində akril boya" },
  },
];

/** Опечатки/регистр в названиях из исходных имён файлов (ключ — в нижнем регистре). */
const TITLE_CORRECTIONS: Record<string, string> = {
  "waterside panoramam": "Waterside Panorama",
  "a strong along the baku boulevard": "A Stroll along the Baku Boulevard",
  "evening over the bosphorus": "Evening over the Bosphorus",
  "hypnopompik": "Hypnopompic",
  "karabakh_series": "Karabakh series",
  "metamophosis- blue": "Metamorphosis - Blue",
};

/**
 * Техники из "свободных" EN-имён без запятых: "Title  medium  WxH  price AZN".
 * Шаблоны применяются к концу строки (после вырезания размера и цены).
 */
const FREEFORM_TECHNIQUES: { pattern: RegExp; medium: Localized }[] = [
  {
    pattern: /acr[iy]l\w*\s*(?:,\s*)?(?:mix\s*media|&\s*mixed\s*media)$/i,
    medium: { en: "Acrylic, mixed media", az: "Akril, qarışıq texnika" },
  },
  {
    pattern: /digital\s*art\s*(?:,\s*)?(?:mix\s*media|&\s*mixed\s*media)$/i,
    medium: { en: "Digital art, mixed media", az: "Rəqəmsal incəsənət, qarışıq texnika" },
  },
  {
    pattern: /digital\s*art$/i,
    medium: { en: "Digital art", az: "Rəqəmsal incəsənət" },
  },
  {
    pattern: /acr[iy]l\w*\s*-\s*oil$/i,
    medium: { en: "Acrylic, oil", az: "Akril, yağlı boya" },
  },
  {
    pattern: /pencil\s*on\s*paper$/i,
    medium: { en: "Pencil on paper", az: "Kağız üzərində karandaş" },
  },
  {
    pattern: /acr[iy]l\w*$/i,
    medium: { en: "Acrylic", az: "Akril" },
  },
];
interface ParsedArtwork {
  sourceFile: string;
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

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

/** Устойчивый к регистру/расширению uuid-подобный слаг из имени файла. */
function slugFromName(sourceFile: string): string {
  const hex = createHash("sha1").update(sourceFile).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function parseAzerbaijaniFileName(fileName: string) {
  const sourceFile = fileName.normalize("NFC");
  const withoutExt = sourceFile.replace(/\.[^.]+$/, "").replace(/[\s.]+$/, "");
  const match = withoutExt.match(FILE_RE);
  if (!match) return null;

  const rawTech = match[2];
  if (!rawTech) return null;
  const tech = rawTech.replace(/\s+/g, " ").toLowerCase();
  const technique = TECHNIQUES.find((item) => item.pattern.test(tech));
  if (!technique) return null;

  const title = (match[1] ?? "").replace(/\s+/g, " ").trim();
  if (!title) return null;

  const widthCm = Number(match[3]);
  const heightCm = Number(match[4]);
  const priceAzn = Number(match[5]);
  if (!widthCm || !heightCm || !Number.isFinite(priceAzn)) return null;

  const uuid = slugFromName(sourceFile);

  return {
    sourceFile,
    slug: `artwork-${uuid}`,
    title,
    medium: technique.medium,
    dimensions: `${widthCm} × ${heightCm} cm`,
    widthCm,
    heightCm,
    image: `/uploads/artworks/${uuid}.webp`,
    availability: "Available" as const,
    description: { en: "", az: "" },
    year: "",
    priceAzn,
    displayed: false,
    tondo: false,
  } satisfies ParsedArtwork;
}

/**
 * Английский формат: "<Title>, <technique>, <WxH>, <price> azn" — порядок полей и
 * разделители ("," или ".") могут плавать, поэтому размер и цена вырезаются по
 * шаблону, а техника ищется среди оставшихся сегментов.
 */
function parseEnglishFileName(fileName: string): ParsedArtwork | null {
  const sourceFile = fileName.normalize("NFC");
  const withoutExt = sourceFile.replace(/\.[^.]+$/, "").replace(/[\s.]+$/, "");

  const sizeMatch = withoutExt.match(/(\d+)\s*[x×]\s*(\d+)/i);
  if (!sizeMatch) return null;
  const withoutSize = withoutExt.replace(sizeMatch[0], " ");

  const priceMatch = withoutSize.match(/(\d+)\s*(?:azn|manat)\b/i);
  if (!priceMatch) return null;
  const withoutPrice = withoutSize.replace(priceMatch[0], " ");

  const segments = withoutPrice
    .split(/[,.]/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (segments.length < 2) return null;

  const techniqueIndex = segments.findIndex((part) =>
    ENGLISH_TECHNIQUES.some((item) => item.pattern.test(part))
  );
  if (techniqueIndex === -1) return null;
  const technique = ENGLISH_TECHNIQUES.find((item) => item.pattern.test(segments[techniqueIndex]));
  if (!technique) return null;

  const rawTitle = segments.filter((_, index) => index !== techniqueIndex).join(", ");
  if (!rawTitle) return null;
  const title = TITLE_CORRECTIONS[rawTitle.toLowerCase()] ?? rawTitle;

  const widthCm = Number(sizeMatch[1]);
  const heightCm = Number(sizeMatch[2]);
  const priceAzn = Number(priceMatch[1]);
  if (!widthCm || !heightCm || !Number.isFinite(priceAzn)) return null;

  const uuid = slugFromName(sourceFile);

  return {
    sourceFile,
    slug: `artwork-${uuid}`,
    title,
    medium: technique.medium,
    dimensions: `${widthCm} × ${heightCm} cm`,
    widthCm,
    heightCm,
    image: `/uploads/artworks/${uuid}.webp`,
    availability: "Available" as const,
    description: { en: "", az: "" },
    year: "",
    priceAzn,
    displayed: false,
    tondo: false,
  } satisfies ParsedArtwork;
}

/**
 * "Свободный" EN-формат без запятых: "Title medium WxH price AZN" — размер и
 * техника могут идти в любом порядке, в имени встречаются двойные пробелы,
 * дефисы и даже переносы строк.
 */
function parseEnglishFreeformFileName(fileName: string): ParsedArtwork | null {
  const sourceFile = fileName.normalize("NFC");
  const withoutExt = sourceFile.replace(/\.[^.]+$/, "").replace(/[\s.]+$/, "");

  const sizeMatch = withoutExt.match(/(\d+)\s*[x×]\s*(\d+)/i);
  if (!sizeMatch) return null;
  const withoutSize = withoutExt.replace(sizeMatch[0], " ");

  const priceMatch = withoutSize.match(/(\d+)\s*(?:azn|manat)\b/i);
  if (!priceMatch) return null;

  const rest = withoutSize
    .replace(priceMatch[0], " ")
    .replace(/\bcm\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s\-–—,._]+$/, "")
    .trim();
  if (!rest) return null;

  const technique = FREEFORM_TECHNIQUES.find((item) => item.pattern.test(rest));
  if (!technique) return null;

  const rawTitle = rest
    .replace(technique.pattern, "")
    .trim()
    .replace(/[\s\-–—,._]+$/, "")
    .trim();
  if (!rawTitle) return null;
  const title = TITLE_CORRECTIONS[rawTitle.toLowerCase()] ?? rawTitle;

  const widthCm = Number(sizeMatch[1]);
  const heightCm = Number(sizeMatch[2]);
  const priceAzn = Number(priceMatch[1]);
  if (!widthCm || !heightCm || !Number.isFinite(priceAzn)) return null;

  const uuid = slugFromName(sourceFile);

  return {
    sourceFile,
    slug: `artwork-${uuid}`,
    title,
    medium: technique.medium,
    dimensions: `${widthCm} × ${heightCm} cm`,
    widthCm,
    heightCm,
    image: `/uploads/artworks/${uuid}.webp`,
    availability: "Available" as const,
    description: { en: "", az: "" },
    year: "",
    priceAzn,
    displayed: false,
    tondo: false,
  } satisfies ParsedArtwork;
}
function parseFileName(fileName: string): ParsedArtwork | null {
  return (
    parseAzerbaijaniFileName(fileName) ??
    parseEnglishFileName(fileName) ??
    parseEnglishFreeformFileName(fileName)
  );
}

/** Та же лестница сжатия, что в src/app/api/upload/route.ts. */
async function optimizeImage(input: Buffer): Promise<Buffer> {
  const metadata = await sharp(input).metadata();
  for (const attempt of ATTEMPTS) {
    let pipeline = sharp(input).rotate().resize({
      width: attempt.dimension,
      height: attempt.dimension,
      fit: "inside",
      withoutEnlargement: true,
    });
    if (metadata.space && metadata.space !== "srgb") {
      pipeline = pipeline.toColorspace("srgb");
    }
    const output = await pipeline.webp({ quality: attempt.quality }).toBuffer();
    if (output.length <= MAX_OUTPUT_SIZE) return output;
  }
  throw new Error("Image cannot be optimized below the 2MB output size limit.");
}

/**
 * В именах файлов порядок габаритов встречается и "WxH", и "HxW", поэтому
 * ориентацию (пейзаж/портрет) сверяем с пикселями самого файла: при
 * расхождении меняем widthCm/heightCm местами. Квадратные работы не трогаем.
 */
async function orientFromImage(artwork: ParsedArtwork): Promise<ParsedArtwork> {
  const metadata = await sharp(path.join(TAKE_DIR, artwork.sourceFile)).metadata();
  if (!metadata.width || !metadata.height) return artwork;

  // EXIF-ориентация 5–8 — поворот на 90°; optimizeImage() применяет его через rotate().
  const rotated = (metadata.orientation ?? 1) >= 5;
  const imageWidth = rotated ? metadata.height : metadata.width;
  const imageHeight = rotated ? metadata.width : metadata.height;

  if (imageWidth === imageHeight || artwork.widthCm === artwork.heightCm) return artwork;
  const imageIsLandscape = imageWidth > imageHeight;
  const declaredIsLandscape = artwork.widthCm > artwork.heightCm;
  if (imageIsLandscape === declaredIsLandscape) return artwork;

  const widthCm = artwork.heightCm;
  const heightCm = artwork.widthCm;
  console.log(
    `swap   ${artwork.title}: ${artwork.widthCm}×${artwork.heightCm} -> ${widthCm}×${heightCm} cm (image ${imageWidth}×${imageHeight}px)`
  );
  return { ...artwork, widthCm, heightCm, dimensions: `${widthCm} × ${heightCm} cm` };
}

async function main() {
  const batch = argValue("batch") ?? "batch";
  const force = process.argv.includes("--force");
  const manifestPath = path.join(MANIFEST_DIR, `${batch}-artworks.json`);

  if (!existsSync(TAKE_DIR)) throw new Error(`Source folder not found: ${TAKE_DIR}`);
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(MANIFEST_DIR, { recursive: true });

  const files = readdirSync(TAKE_DIR).filter((name) => /\.(jpe?g|png|webp)$/i.test(name));
  if (files.length === 0) throw new Error(`No images found in ${TAKE_DIR}`);

  const artworks: ParsedArtwork[] = [];
  const failed: string[] = [];

  for (const file of files) {
    const parsed = parseFileName(file);
    if (!parsed) {
      failed.push(file);
      continue;
    }
    artworks.push(parsed);
  }

  if (failed.length > 0) {
    console.warn("Skipped files without recognisable metadata in the name:");
    for (const file of failed) console.warn(`  - ${file}`);
    console.warn('Expected: "<Title> <technique>, <WxH>sm, qiyməti <price> manat.jpg"');
    console.warn('      or: "<Title>, <technique>, <WxH>, <price> azn.jpg"');
    console.warn('      or: "<Title> <medium> <WxH> <price> AZN.jpg"\n');
  }

  if (artworks.length === 0) {
    throw new Error("Nothing parsed — check file names. Nothing was converted.");
  }

  const seenTitles = new Set<string>();
  for (const artwork of artworks) {
    const key = artwork.title.toLowerCase();
    if (seenTitles.has(key)) throw new Error(`Duplicate title in batch: "${artwork.title}"`);
    seenTitles.add(key);
  }

  // Порядок габаритов в имени файла может быть HxW — сверяем с пикселями.
  for (let index = 0; index < artworks.length; index += 1) {
    artworks[index] = await orientFromImage(artworks[index]);
  }

  for (const artwork of artworks) {
    const target = path.resolve(process.cwd(), "public", artwork.image.replace(/^\//, ""));
    if (!force && existsSync(target)) {
      const { size } = await fs.stat(target);
      console.log(`skip   ${path.basename(target)} (already converted, ${(size / 1024 / 1024).toFixed(2)}MB)`);
      continue;
    }
    const input = await fs.readFile(path.join(TAKE_DIR, artwork.sourceFile));
    const output = await optimizeImage(input);
    await fs.writeFile(target, output);
    console.log(
      `write  ${path.basename(target)} ${(input.length / 1024 / 1024).toFixed(1)}MB -> ${(
        output.length / 1024 / 1024
      ).toFixed(2)}MB  ${artwork.title}`
    );
  }

  if (existsSync(manifestPath) && !force) {
    console.log(`\nManifest already exists, left untouched: ${manifestPath}`);
  } else {
    const manifest = {
      artist: {
        slug: argValue("artist-slug") ?? "",
        name: argValue("artist-name") ?? "",
      },
      batch,
      artworks,
    };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
    console.log(`\nManifest written: ${manifestPath}`);
  }

  console.log(`\nParsed ${artworks.length} artworks:`);
  for (const artwork of artworks) {
    console.log(
      `  ${artwork.title} — ${artwork.medium.en} — ${artwork.dimensions} — ${artwork.priceAzn} AZN`
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

