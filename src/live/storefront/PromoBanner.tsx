import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Settings, Product } from "../api";
import { MediaImage } from "../../components/MediaImage";
import "./promo.css";

export function PromoBanner({
  settings,
  name,
  base,
  products,
}: {
  settings: Settings;
  name: string;
  base: string;
  products: Product[];
}) {
  const slides = settings.banners?.length
    ? settings.banners
    : [
        {
          label: "Selamat datang",
          title: settings.hero_title || name,
          image: settings.hero_image_url,
          category: "",
        },
      ];
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [hover, setHover] = useState(false);
  const start = useRef<[number, number] | null>(null),
    swiped = useRef(false);
  useEffect(() => {
    if (count < 2 || paused || hover) return;
    const timer = setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % count);
    }, 6000);
    return () => clearInterval(timer);
  }, [count, paused, hover]);
  const current = index % count;
  return (
    <section
      className="ns-banner"
      aria-label="Sorotan toko"
      aria-roledescription="karusel"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={() => setHover(false)}
      onTouchStart={(e) => {
        const t = e.touches[0];
        start.current = [t.clientX, t.clientY];
        swiped.current = false;
      }}
      onTouchEnd={(e) => {
        if (!start.current || count < 2) return;
        const t = e.changedTouches[0],
          dx = t.clientX - start.current[0],
          dy = t.clientY - start.current[1];
        start.current = null;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy)) {
          swiped.current = true;
          setPaused(true);
          setIndex((current + count + (dx < 0 ? 1 : -1)) % count);
        }
      }}
    >
      {slides.map((slide, i) => {
        const category = products.some((p) => p.category === slide.category)
          ? slide.category
          : "";
        const image =
          slide.image ||
          products.find(
            (p) =>
              p.primary_image_url && (!category || p.category === category),
          )?.primary_image_url ||
          settings.hero_image_url;
        return (
          <Link
            key={i}
            className={"ns-slide" + (current === i ? " current" : "")}
            tabIndex={current === i ? 0 : -1}
            aria-hidden={current !== i}
            onFocus={() => setPaused(true)}
            onClick={(e) => {
              if (swiped.current) {
                e.preventDefault();
                swiped.current = false;
              }
            }}
            to={
              base +
              "/catalog" +
              (category ? "?category=" + encodeURIComponent(category) : "")
            }
          >
            {image && (
              <MediaImage
                src={image}
                alt=""
                fetchPriority={i === 0 ? "high" : "low"}
                decoding="async"
                draggable={false}
              />
            )}
            <div>
              {slide.label && <span>{slide.label}</span>}
              <strong>{slide.title}</strong>
              <b>
                Jelajahi <span aria-hidden="true">→</span>
              </b>
            </div>
          </Link>
        );
      })}
      {count > 1 && (
        <div className="ns-controls">
          {slides.map((s, i) => (
            <button
              key={i}
              type="button"
              aria-label={"Tampilkan " + s.title}
              aria-current={i === current ? "true" : undefined}
              onClick={() => {
                setPaused(true);
                setIndex(i);
              }}
            >
              <span />
            </button>
          ))}
          <button
            type="button"
            aria-label={paused ? "Putar banner" : "Jeda banner"}
            onClick={() => setPaused(!paused)}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                d={paused ? "M3 2L14 8 3 14Z" : "M3 2H7V14H3ZM9 2H13V14H9Z"}
              />
            </svg>
          </button>
        </div>
      )}
    </section>
  );
}
