import React, { useRef } from "react";
import { promptInstall, useInstallState } from "../../pwa/installPrompt";
import { MaskReveal, Reveal, Tilt3D, useSettledAtTop } from "./motion";
import { PhoneAppPreview } from "./PhoneAppPreview";

/** Google Play listing, set once the Android app is published (VITE_PLAY_STORE_URL). */
const PLAY_STORE_URL = (import.meta.env.VITE_PLAY_STORE_URL as string | undefined)?.trim() || "";

export const FlovaInstallApp: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const settled = useSettledAtTop(wrapRef);
  const state = useInstallState();

  async function install() {
    await promptInstall();
  }

  return (
    <div ref={wrapRef} id="install" className="relative z-[16] scroll-mt-16 lg:h-[235svh] lg:-mb-[100svh]">
      <section
        className={`lg:sticky lg:top-0 min-h-[100svh] flex items-center py-16 sm:py-20 bg-white shadow-[0_-20px_50px_rgba(31,26,20,0.08)] transition-[border-radius] duration-200 ${
          settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 md:items-center">
          <Reveal>
            <span className="inline-block px-3.5 py-1.5 rounded-full bg-[#E3F1EC] text-[#0B5D4F] text-xs font-bold mb-4">
              Get FLOVA for Android
            </span>
            <MaskReveal
              lines={["Direct Download", "for Android"]}
              className="text-3xl sm:text-4xl font-black tracking-tight text-[#1F1A14] leading-tight"
            />
            <p className="mt-4 text-base sm:text-lg text-[#5E554A] leading-relaxed">
              Experience the full voice-first financial companion natively on your smartphone.
              Speak in English, Hindi, Kannada, Tamil or Telugu, answer follow-up questions, and scan bills with your camera. No bank login needed.
            </p>

            <div className="mt-8 space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <a
                  href="/download/flova-latest.apk"
                  download="flova-latest.apk"
                  className="flova-btn-motion inline-flex items-center justify-center gap-3 px-8 py-4 rounded-xl bg-[#0B5D4F] text-white font-bold text-base shadow-lg hover:bg-[#08483D] active:scale-[0.98] text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] focus-visible:ring-offset-2"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  <span>Download for Android</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[#5E554A] font-medium">
                <span className="inline-flex items-center gap-1 bg-[#F5EEE0] px-2.5 py-1 rounded-md text-[#1F1A14] font-semibold font-mono tabular-nums">
                  v2.4.0 (Build 10)
                </span>
                <span>APK Size: ~6 MB</span>
                <span>Android 7.0+</span>
                <a
                  href="https://github.com/syed-imadulla/FLOVA/releases/tag/v2.4.0"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#0B5D4F] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] rounded"
                >
                  Release notes
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                {[
                  { title: "Voice in 5 languages", sub: "English, Hindi, Kannada, Tamil, Telugu" },
                  { title: "Receipt OCR", sub: "Scan fuel & parts bills" },
                  { title: "Zero Bank Login", sub: "Private RLS isolation" },
                ].map((cap) => (
                  <div key={cap.title} className="rounded-xl bg-[#FBF6EC] border border-[#EADFCB] px-3 py-2.5">
                    <div className="text-xs font-bold text-[#1F1A14]">{cap.title}</div>
                    <div className="text-[11px] text-[#5E554A] mt-0.5">{cap.sub}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-8 pt-6 border-t border-[#EADFCB]">
              <p className="text-xs font-bold text-[#766C5E] mb-3">
                Other ways to install
              </p>
              {state === "prompt" && (
                <button
                  type="button"
                  onClick={install}
                  className="inline-flex items-center gap-2 text-sm font-semibold text-[#0B5D4F] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D4F] rounded"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 100-18 9 9 0 000 18zm0 0c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9h18" />
                  </svg>
                  <span>Install Web App (PWA) instead</span>
                </button>
              )}
              {state === "ios" && (
                <p className="text-xs text-[#5E554A]">
                  iPhone user? Tap Share and choose <b>Add to Home Screen</b>.
                </p>
              )}
              <div className="mt-2 text-xs text-[#5E554A]">
                {PLAY_STORE_URL ? (
                  <a
                    href={PLAY_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#0B5D4F] underline underline-offset-4"
                  >
                    Get on Google Play Store
                  </a>
                ) : (
                  <span>Google Play Store listing: coming soon</span>
                )}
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
