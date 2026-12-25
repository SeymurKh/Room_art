"use client";

import { useRef } from "react";
import Link from "next/link";
import { useScroll, motion, useTransform, useSpring, useMotionValue, useMotionValueEvent } from "framer-motion";
import { PositionedImage } from "@/components/positioned-image";
import type { Event } from "@/lib/types";
import { getDictionary } from "@/lib/i18n";
import { localeHref, pickLocalized } from "@/lib/i18n/config";
import { useLang } from "@/lib/use-lang";
import { sortEvents } from "@/lib/event-order";

type EventsScrolltellingProps = { events: Event[] };

export const STRIPES: { key: "Upcoming" | "Past"; clipPath: string; align: "left" | "right" }[] = [
  { key: "Upcoming", clipPath: "polygon(0 0, 55% 0, 45% 100%, 0 100%)", align: "left" },
  { key: "Past", clipPath: "polygon(55% 0, 100% 0, 100% 100%, 45% 100%)", align: "right" },
];

export function EventsScrolltelling({ events }: EventsScrolltellingProps) {
  const lang = useLang();
  const t = getDictionary(lang);
  const containerRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start start", "end end"],
  });

  const target = useMotionValue(0);
  const smoothProgress = useSpring(target, { stiffness: 80, damping: 35 });

  // Раскрытие правой полосы растянуто почти на весь скролл секции (0..0.85) с ease,
  // чтобы в конце не оставалось «мёртвой зоны» без движения.
  const pastOpacity = useTransform(smoothProgress, (p) => {
    if (p <= 0) return 0;
    if (p >= 0.85) return 1;
    const x = p / 0.85;
    return x * x * (3 - 2 * x);
  });
  const opacities = [1, pastOpacity];

  useMotionValueEvent(scrollYProgress, "change", (p) => target.set(p));

  if (events.length === 0) return null;

  const hasCurrent = events.some((e) => e.status === "Current");
  const hasUpcoming = events.some((e) => e.status === "Upcoming");
  const leftStatus: Event["status"] | null = hasCurrent ? "Current" : hasUpcoming ? "Upcoming" : null;

  // Сортировка по датам: Past/Current — свежие первыми, Upcoming — ближайшие первыми.
  const ordered = sortEvents(events);
  const leftEvent = leftStatus
    ? ordered.find((e) => e.status === leftStatus && e.featured) ??
      ordered.find((e) => e.status === leftStatus) ??
      null
    : null;

  const pastEvents = ordered.filter((e) => e.status === "Past");
  const featuredPast = pastEvents.find((e) => e.featured) ?? pastEvents[0] ?? null;
  const featuredPastIndex = featuredPast
    ? pastEvents.findIndex((e) => e.slug === featuredPast.slug)
    : -1;
  // Следующее Past-событие — сосед featured по списку (после него, иначе перед ним).
  const nextPast =
    featuredPastIndex === -1
      ? null
      : pastEvents[featuredPastIndex + 1] ?? pastEvents[featuredPastIndex - 1] ?? null;

  // Нет ни текущего, ни будущего события: левая полоса — featured Past, правая —
  // следующий Past. Единственное Past-событие показываем одним кадром без разреза.
  const singlePast = leftStatus === null && nextPast === null ? featuredPast : null;
  const stripes: { key: string; clipPath: string | undefined; align: "left" | "right" }[] = singlePast
    ? [{ key: "Past", clipPath: undefined, align: "left" }]
    : STRIPES;

  const labels: [string, string] = [
    hasCurrent ? t.events.nowShowing : hasUpcoming ? t.events.upcoming : t.events.past,
    t.events.past,
  ];
  const noEventLabels: [string, string] = [
    leftStatus === null ? t.events.noPast : hasCurrent ? t.events.noCurrent : t.events.noUpcoming,
    t.events.noPast,
  ];

  const scrolled: readonly [Event | null, Event | null] = leftStatus
    ? [leftEvent, featuredPast]
    : [featuredPast, nextPast];

  return (
    <div ref={containerRef} className="relative hidden md:block" style={{ height: "180vh" }}>
      <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 h-32 bg-linear-to-b from-[#0c0c0b] to-transparent" />

      <section className="sticky top-0 h-screen overflow-hidden bg-[#11100e]">
        {stripes.map((stripe, i) => {
          const event = scrolled[i];
          const opacity = opacities[i];
          return (
            <motion.div
              key={stripe.key}
              className="absolute inset-0"
              style={{ clipPath: stripe.clipPath, opacity }}
            >
              {event ? (
                <Link
                  href={localeHref(lang, `/events/${event.slug}`)}
                  className="group relative block h-full w-full"
                >
                  <div className="absolute inset-0">
                    {event.image ? (
                      <PositionedImage
                        src={event.image}
                        alt={event.title}
                        transform={event.heroTransform}
                        containerClassName="h-full w-full"
                        clipPath={stripe.clipPath}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#11100e]">
                        <p className="room-serif text-sm text-white/30">{t.events.noImage}</p>
                      </div>
                    )}
                  </div>
                  <div
                    className={`absolute inset-x-0 bottom-0 z-10 flex items-end px-8 pb-16 md:px-12 md:pb-20 ${
                      stripe.align === "right" ? "justify-end text-right" : "justify-start text-left"
                    }`}
                  >
                    <div className="max-w-md">
                      <p className="section-kicker text-[#f4f1ea]/60">{labels[i]}</p>
                      <p className="room-serif mt-3 text-3xl leading-tight text-[#f4f1ea] transition-transform duration-500 group-hover:-translate-y-1 md:text-4xl">
                        {event.title}
                      </p>
                      <p className="section-kicker mt-3 text-[#f4f1ea]/60">{pickLocalized(event.date, lang)}</p>
                    </div>
                  </div>
                </Link>
              ) : (
                <div className="flex h-full items-center justify-center opacity-20">
                  <p className="room-serif text-sm text-white/30">{noEventLabels[i]}</p>
                </div>
              )}
            </motion.div>
          );
        })}
        <div className="pointer-events-none absolute bottom-6 left-0 right-0 z-30 text-center">
          <p className="room-serif text-sm italic text-[#f4f1ea]/25 md:text-base">
            {t.events.title}
          </p>
        </div>
      </section>

      <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 h-32 bg-linear-to-b from-transparent to-[#ebe7df]" />
    </div>
  );
}

