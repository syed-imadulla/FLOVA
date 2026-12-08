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
        className={`lg:sticky lg:top-0 min-h-[100svh] flex items-center py-16 sm:py-20 bg-white shadow-[0_-20px_50px_rgba(22,24,29,0.08)] transition-[border-radius] duration-200 ${
          settled ? "rounded-t-none" : "rounded-t-2xl sm:rounded-t-3xl"
        }`}
      >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 md:items-center">
          <Reveal>
            <span className="inline-block px-3.5 py-1.5 rounded-full bg-[#E8F3EF] text-[#0F5C4C] text-xs font-bold mb-4">
              Get FLOVA for Android
            </span>
            <MaskReveal
              lines={["Direct Download", "for Android"]}
              className="text-3xl sm:text-4xl font-black tracking-tight text-[#16181D] leading-tight"
            />
            <p className="mt-4 text-base sm:text-lg text-[#5D6B66] leading-relaxed">
              Experience the full voice-first financial companion natively on your smartphone.
              Includes conversational voice in 10+ languages, follow-up Q&amp;A, native receipt camera OCR, and offline security.
            </p>

            <div className="mt-8 space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <a
                  href="/download/flova-latest.apk"
                  download="flova-latest.apk"
                  className="flova-btn-motion inline-flex items-center justify-center gap-3 px-8 py-4 rounded-xl bg-[#0F5C4C] text-white font-bold text-base shadow-lg hover:bg-[#0c4d40] active:scale-[0.98] text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] focus-visible:ring-offset-2"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  <span>Download for Android</span>
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[#5D6B66] font-medium">
                <span className="inline-flex items-center gap-1 bg-[#F2EFE9] px-2.5 py-1 rounded-md text-[#16181D] font-semibold font-mono tabular-nums">
                  v2.2.1 (Build 8)
                </span>
                <span>APK Size: ~50 MB</span>
                <span>Android 7.0+</span>
                <a
                  href="https://github.com/syed-imadulla/FLOVA/releases/tag/v2.2.1"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#0F5C4C] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] rounded"
                >
                  Release notes
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                {[
                  { title: "Offline Voice", sub: "Log in 10+ languages" },
                  { title: "Receipt OCR", sub: "Scan fuel & parts bills" },
                  { title: "Zero Bank Login", sub: "Private RLS isolation" },
                ].map((cap) => (
                  <div key={cap.title} className="rounded-xl bg-[#FAF7F2] border border-[#E5E2DC] px-3 py-2.5">
                    <div className="text-xs font-bold text-[#16181D]">{cap.title}</div>
                    <div className="text-[11px] text-[#5D6B66] mt-0.5">{cap.sub}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-8 pt-6 border-t border-[#E5E2DC]">
              <p className="text-xs font-bold text-[#7A7468] mb-3">
                Other ways to install
              </p>
              {state === "prompt" && (
                <button
                  type="button"
                  onClick={install}
                  className="inline-flex items-center gap-2 text-sm font-semibold text-[#0F5C4C] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4C] rounded"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 100-18 9 9 0 000 18zm0 0c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9h18" />
                  </svg>
                  <span>Install Web App (PWA) instead</span>
                </button>
              )}
              {state === "ios" && (
                <p className="text-xs text-[#5D6B66]">
                  iPhone user? Tap Share and choose <b>Add to Home Screen</b>.
                </p>
              )}
              <div className="mt-2 text-xs text-[#5D6B66]">
                {PLAY_STORE_URL ? (
                  <a
                    href={PLAY_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#0F5C4C] underline underline-offset-4"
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
