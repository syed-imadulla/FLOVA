import React, { useEffect, useRef, useState } from "react";
import { MaskReveal, Reveal, Tilt3D, useSettledAtTop } from "./motion";
import { PhoneAppPreview } from "./PhoneAppPreview";

/** Every published APK, newest first (GitHub releases). */
export const RELEASES_URL = "https://github.com/syed-imadulla/FLOVA/releases";
/** Published PDF user manual on GitHub releases. */
export const MANUAL_URL = "https://github.com/syed-imadulla/FLOVA/releases/download/v2.10.0/FLOVA-User-Manual-v2.10.0.pdf";

/** Google Play listing, set once the Android app is published (VITE_PLAY_STORE_URL). */
const PLAY_STORE_URL = (import.meta.env.VITE_PLAY_STORE_URL as string | undefined)?.trim() || "";

/** The real Android home screen widgets (pictures cut from a phone), light and dark. */
const HomeWidgetsStrip: React.FC = () => {
  const [dark, setDark] = useState(true);
  const theme = dark ? "dark" : "light";
  return (
    <div className="rounded-2xl border border-[#EADFCB] bg-[#FBF6EC] p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-[#1F1A14]">Home screen widgets</div>
          <div className="text-[11px] text-[#5E554A] leading-snug">Tap Speak without opening the app</div>
        </div>
        <div role="group" aria-label="Widget theme" className="inline-flex rounded-lg bg-[#EFE6D6] p-0.5 text-[11px] font-semibold">
          {[
            { label: "Dark", value: true },
            { label: "Light", value: false },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              aria-pressed={dark === opt.value}
              onClick={() => setDark(opt.value)}
              className={`px-2.5 py-1 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] ${
                dark === opt.value ? "bg-white text-[#1F1A14] shadow-sm" : "text-[#5E554A]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <div
        className={`mt-2.5 flex items-start justify-center gap-3 rounded-xl px-3 pt-3 pb-2 transition-colors ${
          dark ? "bg-[#2A2622]" : "bg-[#3B3A38]"
        }`}
      >
        <figure className="m-0 flex flex-col items-center gap-1 basis-[30%]">
          <img
            src={`/widgets/speak-${theme}.png`}
            alt="FLOVA Speak widget: a mic button and the word Speak"
            width={409}
            height={410}
            loading="lazy"
            className="w-full h-auto"
          />
          <figcaption className="text-[10px] text-white/85">FLOVA</figcaption>
        </figure>
        <figure className="m-0 flex flex-col items-center gap-1 basis-[70%]">
          <img
            src={`/widgets/quick_4x2-${theme}.png`}
            alt="FLOVA Quick actions widget: Speak, Add, Receipt and History"
            width={917}
            height={387}
            loading="lazy"
            className="w-full h-auto"
          />
          <figcaption className="text-[10px] text-white/85">FLOVA</figcaption>
        </figure>
      </div>
      <p className="mt-1.5 text-[11px] text-[#5E554A] leading-snug">
        Long-press your home screen, tap <b>Widgets</b>, find <b>FLOVA</b>. Quick actions also comes in 2×2 and 3×2.
      </p>
    </div>
  );
};

export const FlovaInstallApp: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const settled = useSettledAtTop(wrapRef);
  const [canStick, setCanStick] = useState(false);

  useEffect(() => {
    const check = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const contentH = contentRef.current?.offsetHeight ?? 0;
      // Only pin when desktop width (>= 1024) and content + 88px navbar/bottom breathing room fits cleanly
      setCanStick(vw >= 1024 && contentH > 0 && contentH + 88 <= vh);
    };
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    if (ro && contentRef.current) ro.observe(contentRef.current);
    window.addEventListener("resize", check);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", check);
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      id="install"
      className={`relative z-[16] scroll-mt-16 ${canStick ? "lg:h-[235svh] lg:-mb-[100svh]" : ""}`}
    >
      <section
        className={`${
          canStick ? "lg:sticky lg:top-0 lg:min-h-[100svh]" : ""
        } flex items-center py-14 sm:py-16 lg:pt-20 lg:pb-8 bg-white shadow-[0_-20px_50px_rgba(31,26,20,0.08)] transition-[border-radius] duration-200 overflow-x-clip ${
          settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
        <div ref={contentRef} className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:gap-8 md:grid-cols-2 md:items-center">
            <Reveal>
              <span className="inline-block px-3.5 py-1 rounded-full bg-[#E3F1EC] text-[#0B5D4F] text-xs font-bold mb-2.5">
                Get FLOVA for Android
              </span>
              <MaskReveal
                lines={["Direct Download", "for Android"]}
                className="text-3xl sm:text-4xl lg:text-4xl font-black tracking-tight text-[#1F1A14] leading-[1.08]"
              />
              <p className="mt-2.5 text-sm sm:text-base text-[#5E554A] leading-relaxed">
                Experience the full voice-first financial companion natively on your smartphone.
                Speak in English, Hindi, Kannada, Tamil or Telugu, answer follow-up questions, and scan bills with your camera. No bank login needed.
              </p>

              <div className="mt-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <a
                    href="/download/flova-latest.apk"
                    download="flova-latest.apk"
                    className="flova-btn-motion inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-xl bg-[#0B5D4F] text-white font-bold text-sm sm:text-base shadow-lg hover:bg-[#08483D] active:scale-[0.98] text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] focus-visible:ring-offset-2"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    <span>Download for Android</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#5E554A] font-medium">
                  <span className="inline-flex items-center gap-1 bg-[#F5EEE0] px-2.5 py-0.5 rounded-md text-[#1F1A14] font-semibold font-mono tabular-nums">
                    v2.10.0
                  </span>
                  <span>APK Size: ~6 MB</span>
                  <span>Android 7.0+</span>
                  <a
                    href="https://github.com/syed-imadulla/FLOVA/releases/tag/v2.10.0"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#0B5D4F] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] rounded"
                  >
                    Release notes
                  </a>
                  <a
                    href={MANUAL_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#0B5D4F] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] rounded"
                  >
                    User manual (PDF)
                  </a>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  {[
                    { title: "Voice in 5 languages", sub: "English, Hindi, Kannada, Tamil, Telugu" },
                    { title: "Receipt OCR", sub: "Scan fuel & parts bills" },
                    { title: "Zero Bank Login", sub: "Private RLS isolation" },
                  ].map((cap) => (
                    <div key={cap.title} className="rounded-xl bg-[#FBF6EC] border border-[#EADFCB] px-2.5 py-2">
                      <div className="text-xs font-bold text-[#1F1A14]">{cap.title}</div>
                      <div className="text-[11px] text-[#5E554A] mt-0.5 leading-snug">{cap.sub}</div>
                    </div>
                  ))}
                </div>

                <HomeWidgetsStrip />
              </div>

              <div className="mt-4 pt-3.5 border-t border-[#EADFCB] space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#766C5E]">How to install</p>
                <ol className="list-decimal pl-4 space-y-0.5 text-xs sm:text-[13px] text-[#3D352B] leading-snug">
                  <li>Tap <b>Download for Android</b> and open the file when it finishes.</li>
                  <li>If Android asks, allow installing apps from your browser.</li>
                  <li>Tap <b>Install</b>. Updates install over the old version and keep your data.</li>
                </ol>
                <p className="text-xs sm:text-[13px] text-[#5E554A] pt-0.5">
                  New to FLOVA?{" "}
                  <a
                    href={MANUAL_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#0B5D4F] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] rounded"
                  >
                    Read the user manual (PDF, 13 pages)
                  </a>
                  .
                </p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-xs sm:text-[13px]">
                  <a
                    href={RELEASES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#0B5D4F] underline underline-offset-4"
                  >
                    All versions and older APKs
                  </a>
                  {PLAY_STORE_URL ? (
                    <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#0B5D4F] underline underline-offset-4">
                      Get it on Google Play
                    </a>
                  ) : null}
                </div>
              </div>
            </Reveal>

            <Reveal delayMs={120} className="flex justify-center">
              <Tilt3D maxDeg={8} className="flex justify-center">
                <PhoneAppPreview mode="home" compact />
              </Tilt3D>
            </Reveal>
          </div>
        </div>
      </section>
    </div>
  );
};
