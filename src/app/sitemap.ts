import type { MetadataRoute } from "next";
import { getSiteData } from "@/lib/site-data";

const BASE = "https://roomgallery.art";

/** Пара URL-ов одной страницы в обеих локали + hreflang-альтернативы. */
function entry(
  path: string,
  opts: { changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"]; priority: number }
): MetadataRoute.Sitemap[number] {
  return {
    url: `${BASE}${path}`,
    lastModified: new Date(),
    changeFrequency: opts.changeFrequency,
    priority: opts.priority,
    alternates: {
      languages: {
        en: `${BASE}${path}`,
        az: `${BASE}/az${path === "/" ? "" : path}`,
      },
    },
  };
}

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const data = await getSiteData();
  return [
    entry("/", { changeFrequency: "weekly", priority: 1 }),
    entry("/gallery", { changeFrequency: "weekly", priority: 0.9 }),
    entry("/artists", { changeFrequency: "monthly", priority: 0.8 }),
    entry("/events", { changeFrequency: "weekly", priority: 0.8 }),
    entry("/about", { changeFrequency: "monthly", priority: 0.6 }),
    entry("/contact", { changeFrequency: "monthly", priority: 0.5 }),
    ...data.artworks.map((artwork) =>
      entry(`/gallery/${artwork.slug}`, { changeFrequency: "monthly", priority: 0.7 })
    ),
    ...data.artists.map((artist) =>
      entry(`/artists/${artist.slug}`, { changeFrequency: "monthly", priority: 0.7 })
    ),
    ...data.events.map((event) =>
      entry(`/events/${event.slug}`, { changeFrequency: "monthly", priority: 0.7 })
    ),
  ];
}