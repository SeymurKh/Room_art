"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import { animate, motion, useScroll, useSpring, useMotionValue, useMotionValueEvent, useTransform, type MotionValue } from "framer-motion";
import { ChevronDown, SkipForward } from "lucide-react";
import Link from "next/link";
import type { Artwork } from "@/lib/types";
import { buildArtworkHref } from "@/lib/artwork-nav";
import { ArtworkFrame } from "@/components/artwork-frame";
import { clamp } from "@/lib/utils";
import { getDictionary } from "@/lib/i18n";
import { useLang } from "@/lib/use-lang";
import type { Locale } from "@/lib/i18n/config";

type GalleryScrolltellingProps = {
  artworks: Artwork[];
  scale?: number;
  onScaleChange?: (scale: number) => void;
};

/** Один кадр галереи: opacity считается MotionValue-ом, поэтому скролл не вызывает ререндеров. */
function GallerySlide({
  artwork,
  index,
  count,
  progress,
  active,
  priority,
  scale,
  lang,
}: {
  artwork: Artwork;
  index: number;
  count: number;
  progress: MotionValue<number>;
  active: boolean;
  priority: boolean;
  scale: number;
  lang: Locale;
}) {
  // Треугольный профиль: opacity = 1 в центре, 0 у соседа
  const opacity = useTransform(progress, (p) => {
    if (count <= 1) return 1;
    const center = index / (count - 1);
    const dist = Math.abs(p - center) * (count - 1);
    return Math.max(0, 1 - dist);
  });

  return (
    <motion.div
      className="absolute inset-0 flex items-center justify-center overflow-hidden"
      style={{ opacity, pointerEvents: active ? "auto" : "none" }}
    >
      <Link
        href={buildArtworkHref(artwork.slug, { kind: "displayed" }, lang)}
        aria-label={artwork.title}
        className="block cursor-pointer"
        tabIndex={active ? 0 : -1}
      >
        <ArtworkFrame artwork={artwork} priority={priority} scale={scale} />
      </Link>
    </motion.div>
  );
}

/**
 * Scrolltelling gallery — сцена-стена.
 * Инерционный скролл с кроссфейдом и снапом к ближайшей картине при остановке.
 */
export function GalleryScrolltelling({ artworks, scale = 1, onScaleChange }: GalleryScrolltellingProps) {
  const lang = useLang();
  const t = getDictionary(lang);
  const containerRef = useRef<HTMLDivElement>(null);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ["start start", "end end"],
  });

  // target для spring — сырой прогресс, который потом снапится
  const target = useMotionValue(0);
  const smoothProgress = useSpring(target, { stiffness: 110, damping: 30 });
  const snapAnimationRef = useRef<ReturnType<typeof animate> | null>(null);

  const n = artworks.length;
  const [activeIndex, setActiveIndex] = useState(0);
  const [scrolled, setScrolled] = useState(false);

  // В state попадает только смена активной картины — без ререндеров на каждый кадр
  useMotionValueEvent(smoothProgress, "change", (p) => {
    if (n <= 1) return;
    if (p > 0.5 / (n - 1)) setScrolled(true);
    const next = Math.round(clamp(p, 0, 1) * (n - 1));
    setActiveIndex((prev) => (prev === next ? prev : next));
  });

  // Обновляем target при скролле
  useMotionValueEvent(scrollYProgress, "change", (p) => {
    // Пользователь снова скроллит — прерываем доводку и очищаем таймер
    if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    snapAnimationRef.current?.stop();
    snapAnimationRef.current = null;

    // Пока скроллим — target идёт за скроллом
    target.set(p);

    // Доводим до ближайшей картины через 200ms после остановки (плавно, без скачка скорости)
    snapTimerRef.current = setTimeout(() => {
      if (n === 1) return;
      const snapped = clamp(Math.round(p * (n - 1)) / (n - 1), 0, 1);
      snapAnimationRef.current = animate(target, snapped, { type: "spring", stiffness: 220, damping: 30 });
    }, 200);
  });

  const progressScale = useTransform(smoothProgress, (p) => clamp(p, 0, 1));

  // Cleanup snap timer on unmount
  useEffect(() => {
    return () => {
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    };
  }, []);

  const handleSkip = useCallback(() => {
    if (!containerRef.current || n <= 1) return;
    const containerRect = containerRef.current.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const targetScroll = window.scrollY + containerRect.bottom - viewportHeight;
    window.scrollTo({ top: targetScroll, behavior: "smooth" });
  }, [n]);

  return (
    <div ref={containerRef} className="relative" style={{ height: n <= 1 ? "100vh" : `${n * 80}vh` }}>
      <section
        className="sticky top-0 flex h-screen flex-col items-center justify-center overflow-hidden"
        style={{
          backgroundImage: "url('/assets/room-wall.png')",
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      >
        {/* Затемняющий оверлей поверх фона, под картинами */}
        <div className="pointer-events-none absolute inset-0 bg-black/45" aria-hidden="true" />

        {/* Картины — непрерывный кроссфейд */}
        {artworks.map((artwork, i) => (
          <GallerySlide
            key={artwork.slug}
            artwork={artwork}
            index={i}
            count={n}
            progress={smoothProgress}
            active={i === activeIndex}
            priority={i === 0}
            scale={scale}
            lang={lang}
          />
        ))}

        {/* Одна общая тень под картиной */}
        <div className="pointer-events-none absolute bottom-10 left-1/2 h-9 w-[62%] -translate-x-1/2 rounded-full bg-black/22 blur-2xl" />

        {/* Scroll hint — bouncing arrow */}
        <div
          className="pointer-events-none absolute inset-x-0 top-8 z-30 flex justify-center transition-opacity duration-700"
          style={{ opacity: scrolled ? 0 : 1 }}
        >
          <div className="flex flex-col items-center gap-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/50">{t.gallery.scrollHint}</span>
            <ChevronDown size={20} className="text-white/50 animate-bounce" />
          </div>
        </div>

        {/* Текст-табличка + индикатор прогресса + переключатели внизу */}
        <div className="pointer-events-none absolute bottom-4 left-0 right-0 z-30 flex flex-col items-center gap-3 text-center">
          <p className="room-serif text-base italic text-[#6f6a61] md:text-lg">
            {t.gallery.onDisplayTitle}
          </p>
          {/* Индикатор прогресса — полоска с метками */}
          <div className="flex items-center gap-3">
            <div className="relative flex h-1 w-48 items-center rounded-full bg-white/12 md:w-64">
              <motion.div
                className="h-full w-full origin-left rounded-full bg-[#f4f1ea]/80"
                style={{ scaleX: progressScale }}
              />
              {/* Метки-деления для каждой картины */}
              {artworks.map((_, i) => {
                const left = n === 1 ? 50 : (i / (n - 1)) * 100;
                return (
                  <span
                    key={i}
                    className="absolute top-1/2 h-2 w-0.5 -translate-y-1/2 bg-white/50"
                    style={{ left: `${left}%` }}
                  />
                );
              })}
            </div>
          </div>
          {/* Переключатель масштаба + Skip */}
          {onScaleChange ? (
            <div className="pointer-events-auto flex items-center gap-2">
              {([1, 1.4, 1.8] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onScaleChange(s)}
                  className={`px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] transition ${
                    scale === s
                      ? "bg-[#f4f1ea] text-[#11100e]"
                      : "bg-white/10 text-white/60 hover:bg-white/15"
                  }`}
                >
                  x{s === 1 ? "1" : s === 1.4 ? "2" : "3"}
                </button>
              ))}
              {n > 1 && (
                <button
                  type="button"
                  onClick={handleSkip}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white/60 transition hover:bg-white/10 hover:text-white/80"
                  aria-label={t.gallery.skipToNext}
                >
                  {t.gallery.skip} <SkipForward size={12} />
                </button>
              )}
            </div>
          ) : null}
        </div>
      </section>

      {/* Fade to the section below */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 h-32 bg-linear-to-b from-transparent to-[#0c0c0b]" />
    </div>
  );
}