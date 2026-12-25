"use client";

import { useMemo, useState, useEffect } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import type { SiteData } from "@/lib/types";
import { useTypewriter } from "@/lib/use-typewriter";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { RoomImage } from "@/components/room-image";
import { HeroSlideshowShader } from "@/components/hero-slideshow-shader";
import { ParallaxWindow } from "@/components/parallax-window";
import { GalleryScrolltelling } from "@/components/gallery-scrolltelling";
import { MobileArtworkCarousel } from "@/components/mobile-artwork-carousel";
import { ArtistsCarousel } from "@/components/artists-carousel";
import { EventsScrolltelling } from "@/components/events-scrolltelling";
import { MobileEventsCarousel } from "@/components/mobile-events-carousel";
import { getDictionary, type Dictionary } from "@/lib/i18n";
import {
  localeHref,
  pickLocalized,
  type Locale,
} from "@/lib/i18n/config";
import { useLang } from "@/lib/use-lang";
import { sortEvents } from "@/lib/event-order";

const reveal = {
  initial: { opacity: 0, y: 26 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-80px" },
  transition: { duration: 0.8, ease: "easeOut" },
} as const;

export function HomeExperience({ data }: { data: SiteData }) {
  const lang: Locale = useLang();
  const dict: Dictionary = getDictionary(lang);
  const { word, cursor } = useTypewriter(dict.home.typewriter);
  // События в порядке статусов и дат: Current/Past — свежие первыми, Upcoming — ближайшие первыми.
  const orderedEvents = useMemo(() => sortEvents(data.events), [data.events]);
  const currentEvents = orderedEvents.filter((item) => item.status === "Current");
  const current = currentEvents.find((item) => item.featured) ?? currentEvents[0] ?? null;
  const upcomingList = orderedEvents.filter((item) => item.status === "Upcoming");
  const upcoming = upcomingList.find((item) => item.featured) ?? upcomingList[0] ?? null;
  const pastList = orderedEvents.filter((item) => item.status === "Past");
  const pastFallback = current ? null : pastList.find((item) => item.featured) ?? pastList[0] ?? null;
  const displayedArtworks = data.artworks.filter((a) => a.displayed);
  const [galleryScale, setGalleryScale] = useState(1);

  const [currentIndex, setCurrentIndex] = useState(0);
  const activeCurrent = currentEvents.length > 0 ? currentEvents[currentIndex % currentEvents.length] : null;

  useEffect(() => {
    if (currentEvents.length <= 1) return;
    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % currentEvents.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [currentEvents.length]);

  const showcase = [
    {
      kicker: current ? dict.home.kickerCurrent : pastFallback ? dict.home.kickerPast : dict.home.kickerEvents,
      title: current?.title ?? pastFallback?.title ?? dict.home.allEvents,
      meta: current ? pickLocalized(current.date, lang) : pastFallback ? pickLocalized(pastFallback.date, lang) : "",
      href: current ? `/events/${current.slug}` : pastFallback ? `/events/${pastFallback.slug}` : "/events",
    },
    ...(upcoming
      ? [
          {
            kicker: dict.home.kickerUpcoming,
            title: upcoming.title,
            meta: pickLocalized(upcoming.date, lang),
            href: `/events/${upcoming.slug}`,
          },
        ]
      : []),
    {
      kicker: dict.home.kickerCollection,
      title: dict.home.explore,
      meta: dict.home.exploreMeta,
      href: "/gallery",
    },
  ];

  // Имена содержат хеш содержимого: новая версия фото = новый URL,
  // поэтому браузер и CDN не отдают старый файл из 30-дневного кеша.
  // Кадры готовятся скриптом scripts/prepare-hero-images.ts (npm run hero:prepare).
  const slideshowImages = useMemo(() => [
    "/assets/hero/hero-1.7398cdb5.webp",
    "/assets/hero/hero-2.78aaf5d4.webp",
    "/assets/hero/hero-3.c066ab19.webp",
    "/assets/hero/hero-4.6c8b7dd8.webp",
  ], []);

  return (
    <main className="bg-[#f4f1ea]">
      <SiteNav dark />

      {/* ===== HERO ===== */}
      <section className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0c0c0b] text-[#f4f1ea]">
        <HeroSlideshowShader images={slideshowImages} />
        <div
          className="room-shell relative z-10 px-4 text-center"
          style={{ textShadow: "0 2px 24px rgba(0,0,0,0.45)" }}
        >
          {/* Desktop — one line */}
          <h1 className="room-serif hidden overflow-visible text-[clamp(2.5rem,6vw,5rem)] font-medium leading-[0.9] md:block">
            <span>{word}</span>
            <span
              className={`ml-1 inline-block w-[0.05em] align-middle font-light ${
                cursor ? "opacity-100" : "opacity-0"
              } transition-opacity duration-75`}
              style={{ backgroundColor: "currentColor", height: "0.75em" }}
            >
              &nbsp;
            </span>
          </h1>
          {/* Mobile — same single line */}
          <h1 className="room-serif overflow-visible text-[clamp(2.75rem,11vw,4.5rem)] font-medium leading-[1.1] md:hidden">
            <span>{word}</span>
            <span
              className={`ml-1 inline-block w-[0.05em] align-middle font-light ${
                cursor ? "opacity-100" : "opacity-0"
              } transition-opacity duration-75`}
              style={{ backgroundColor: "currentColor", height: "0.75em" }}
            >
              &nbsp;
            </span>
          </h1>
        </div>

        {activeCurrent ? (
          <Link
            href={localeHref(lang, `/events/${activeCurrent.slug}`)}
            className="absolute bottom-6 left-6 z-20 flex max-w-[90vw] items-center gap-5 border border-white/15 bg-black/50 p-4 backdrop-blur-md transition hover:bg-black/70 md:bottom-8 md:left-8 md:p-5"
          >
            <div
              key={activeCurrent.slug}
              className="flex items-center gap-3 overflow-hidden md:gap-5"
            >
                <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#0c0c0b] md:h-28 md:w-28">
                  {activeCurrent.image ? (
                    <RoomImage
                      src={activeCurrent.image}
                      alt={activeCurrent.title}
                      fill
                      className="object-contain"
                      fallbackText={activeCurrent.title}
                    />
                  ) : null}
                </div>
                <div className="min-w-0">
                  <p className="section-kicker flex items-center gap-2 text-white/60"><span className="live-dot" /> {dict.home.nowShowing}</p>
                  <p className="room-serif mt-1 truncate text-xl leading-tight text-[#f4f1ea] md:text-2xl">
                    {activeCurrent.title}
                  </p>
                  {pickLocalized(activeCurrent.date, lang) ? (
                    <p className="mt-1 truncate text-sm text-white/60">{pickLocalized(activeCurrent.date, lang)}</p>
                  ) : null}
                  {currentEvents.length > 1 ? (
                    <div className="mt-2 flex gap-1.5">
                      {currentEvents.map((_, i) => (
                        <span
                          key={i}
                          className={`h-1 rounded-full transition-all duration-300 ${
                            i === currentIndex ? "w-4 bg-white/80" : "w-1 bg-white/30"
                          }`}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
          </Link>
        ) : null}
      </section>

      <ParallaxWindow src="/assets/window-bg.jpg" alt={dict.home.roomInteriorAlt} className="hidden md:block">
        <div className={`room-shell grid divide-y divide-white/10 md:divide-x md:divide-y-0 ${showcase.length >= 3 ? "md:grid-cols-3" : showcase.length === 2 ? "md:grid-cols-2" : "md:grid-cols-1"}`}>
          {showcase.map(({ kicker, title, meta, href }) => (
            <Link href={localeHref(lang, href)} key={kicker} className="group block py-8 md:px-8">
              <p className="section-kicker text-white/85">{kicker}</p>
              <p className="room-serif mt-3 text-2xl leading-none text-[#f4f1ea] md:mt-4 md:text-3xl">{title}</p>
              <p className="mt-2 text-sm text-white/80">{meta}</p>
            </Link>
          ))}
        </div>
      </ParallaxWindow>

      {displayedArtworks.length > 0 ? (
        <>
          <div className="hidden md:block">
            <GalleryScrolltelling artworks={displayedArtworks} scale={galleryScale} onScaleChange={setGalleryScale} />
          </div>
          <MobileArtworkCarousel artworks={displayedArtworks} scale={galleryScale} onScaleChange={setGalleryScale} />
        </>
      ) : null}

      <section className="relative flex min-h-screen flex-col justify-center overflow-hidden bg-[#0c0c0b] py-12 md:min-h-0 md:py-32" id="artists">
        <div className="room-shell relative z-10">
          <motion.div {...reveal}>
            <div className="flex flex-wrap items-start justify-between gap-6">
              <div className="max-w-3xl">
                <h2 className="room-serif text-4xl font-medium leading-[0.96] text-[#f4f1ea] sm:text-5xl md:text-7xl">{dict.home.artistsTitle}</h2>
                <p className="mt-5 max-w-xl text-sm leading-7 text-white/62">{dict.home.artistsCopy}</p>
              </div>
              <Link
                href={localeHref(lang, "/artists")}
                className="inline-flex shrink-0 items-center gap-2 border border-white/20 px-5 py-3 text-xs font-semibold uppercase tracking-[0.14em] text-[#f4f1ea] transition hover:bg-white/10"
              >
                {dict.home.allArtists} <ArrowUpRight size={14} />
              </Link>
            </div>
          </motion.div>
          <div className="mt-10 md:mt-12">
            <ArtistsCarousel artists={data.artists} dark lang={lang} />
          </div>
        </div>
      </section>

      <div className="hidden md:block">
        <EventsScrolltelling events={data.events} />
      </div>
      <MobileEventsCarousel events={data.events} />

      <section className="flex min-h-[50vh] items-center bg-[#ebe7df] py-12 md:py-32">
        <div className="room-shell grid gap-10 md:grid-cols-2 md:gap-16">
          <motion.div {...reveal}>
            <h2 className="room-serif text-4xl font-medium leading-[0.96] sm:text-5xl md:text-7xl">{dict.home.aboutTitle}</h2>
            <div className="mt-5 max-w-2xl space-y-4 text-sm leading-7 text-[#6f6a61]">
              <p>{dict.home.aboutP1}</p>
              <p>{dict.home.aboutP2}</p>
              <p>{dict.home.aboutP3}</p>
              <p>{dict.home.aboutP4}</p>
            </div>
          </motion.div>
          <motion.div {...reveal}>
            <h2 className="room-serif text-4xl font-medium leading-[0.96] sm:text-5xl md:text-7xl">{dict.home.connectTitle}</h2>
            <div className="mt-6 border border-black/10 bg-white/35 p-5 md:p-10">
              <p className="text-sm leading-7 text-[#6f6a61]">{pickLocalized(data.settings.address, lang)}</p>
              <p className="mt-3 text-sm md:mt-4">{data.settings.email}</p>
              <p className="text-sm">{data.settings.phone}</p>
              <div className="mt-6 flex flex-wrap gap-3 md:mt-8">
                <Link href={localeHref(lang, "/contact")} className="inline-flex items-center justify-center gap-2 bg-[#11100e] px-6 py-4 text-xs font-semibold uppercase tracking-[0.16em] text-[#f4f1ea]">
                  {dict.home.contactBtn} <ArrowUpRight size={14} />
                </Link>
              </div>
            </div>
          </motion.div>
        </div>
      </section>
      <SiteFooter settings={data.settings} lang={lang} />
    </main>
  );
}