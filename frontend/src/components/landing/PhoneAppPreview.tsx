import React from "react";

export type PhoneScreenMode = "voice" | "home" | "bills" | "checkin" | "widgets";

interface PhoneAppPreviewProps {
  mode: PhoneScreenMode;
  compact?: boolean;
}

// Haldi & Peacock app palette (tailwind.config: brand / haldi / terra / canvas / ink).
const MIC_PATH = (
  <>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 2a3 3 0 00-3 3v7a3 3 0 006 0V5a3 3 0 00-3-3z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v3" />
  </>
);

const Mic: React.FC<{ className?: string; strokeWidth?: number }> = ({ className = "w-4 h-4", strokeWidth = 2.2 }) => (
  <svg className={className} fill="none" stroke="currentColor" strokeWidth={strokeWidth} viewBox="0 0 24 24" aria-hidden="true">
    {MIC_PATH}
  </svg>
);

/** Fixed-dimension phone frame rendering the current Flova app screens without layout shifts. */
export const PhoneAppPreview: React.FC<PhoneAppPreviewProps> = ({ mode, compact = false }) => {
  const dark = mode === "voice" || mode === "bills";
  const greenTop = dark || mode === "home";
  const homeScreen = mode === "widgets";
  return (
    <div
      className={`relative flex flex-col rounded-[2.2rem] border-[8px] border-[#1F1A14] bg-canvas text-ink font-body shadow-[0_24px_60px_rgba(31,26,20,0.20)] overflow-hidden select-none shrink-0 ${
        compact ? "w-[252px] h-[504px]" : "w-[272px] h-[544px]"
      }`}
    >
      {/* Status bar takes the colour of the screen top, like the app */}
      <div
        className={`relative z-10 px-5 pt-2.5 pb-1.5 flex items-center justify-between text-[10px] font-semibold shrink-0 ${
          homeScreen
            ? "bg-[#F1E9DB] text-ink"
            : dark
              ? "bg-[#0E6E5D] text-white"
              : greenTop
                ? "bg-brand-700 text-white"
                : "bg-canvas text-ink-muted"
        }`}
      >
        <span className="tabular-nums">9:41</span>
        <span className="w-16 h-3.5 rounded-full bg-[#1F1A14]" aria-hidden="true" />
        <span className="tabular-nums">5G</span>
      </div>

      {/* Screen body: fixed flex-1 height so switching screens never resizes the phone */}
      <div key={mode} className="flova-phone-flip relative flex-1 overflow-hidden flex flex-col">
        {mode === "voice" && <VoiceScreenMock />}
        {mode === "home" && <HomeScreenMock />}
        {mode === "bills" && <BillsScreenMock />}
        {mode === "checkin" && <CheckinScreenMock />}
        {mode === "widgets" && <WidgetsScreenMock />}
      </div>

      {/* Floating pill nav (mirrors AppLayout.tsx: Home, Activity, centre mic, Insights, More) */}
      {/* The review sheet (bills) and the check-in hide the bar, as in the app */}
      {mode === "voice" || mode === "home" ? (
        <div className="absolute left-2.5 right-2.5 bottom-2.5 z-20 h-[46px] rounded-full bg-white shadow-[0_8px_28px_rgba(31,26,20,0.16)] grid grid-cols-5 items-center text-center text-[8px] font-semibold text-ink-faint">
          <div className={`flex flex-col items-center gap-0.5 ${mode === "home" ? "text-brand-700 font-bold" : ""}`}>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z" />
            </svg>
            <span>Home</span>
          </div>
          <div className="flex flex-col items-center gap-0.5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
            </svg>
            <span>Activity</span>
          </div>
          <div className="flex justify-center">
            <div className={`-mt-6 flex h-[50px] w-[50px] items-center justify-center rounded-full border-[4px] border-canvas text-white shadow-[0_10px_24px_rgba(11,93,79,0.40)] ${dark ? "bg-brand-800" : "bg-brand-700"}`}>
              <Mic className="w-5 h-5" />
            </div>
          </div>
          <div className="flex flex-col items-center gap-0.5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 19h16M7 16V9m5 7V5m5 11v-4" />
            </svg>
            <span>Insights</span>
          </div>
          <div className="flex flex-col items-center gap-0.5">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h.01M12 12h.01M19 12h.01" />
            </svg>
            <span>More</span>
          </div>
        </div>
      ) : null}
    </div>
  );
};

const VOICE_BG = "bg-[radial-gradient(120%_70%_at_50%_0%,#0E6E5D_0%,#08483D_60%,#063A31_100%)]";

const VoiceHeader: React.FC = () => (
  <div className="flex items-start justify-between">
    <div>
      <div className="font-display text-[17px] font-bold leading-tight text-white">Speak</div>
      <div className="text-[9.5px] text-brand-100">Any language. You check first.</div>
    </div>
    <span className="rounded-full bg-white/15 px-2.5 py-1 text-[9.5px] font-bold text-white">English ▾</span>
  </div>
);

const VoiceScreenMock: React.FC = () => (
  <div className={`flex h-full flex-col px-3.5 pt-2 pb-16 ${VOICE_BG}`}>
    <VoiceHeader />

    <div className="mt-3 grid grid-cols-2 gap-1 rounded-full bg-white/10 p-1 text-[10px] font-bold">
      <div className="rounded-full bg-white py-1 text-center text-brand-800">Speak</div>
      <div className="rounded-full py-1 text-center text-white/80">Type</div>
    </div>

    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <div className="relative flex h-[104px] w-[104px] items-center justify-center">
        <span className="absolute inset-0 rounded-full bg-haldi-500/25 animate-pulseRing" aria-hidden="true" />
        <span className="absolute inset-3 rounded-full bg-haldi-500/20" aria-hidden="true" />
        <div className="relative flex h-[72px] w-[72px] items-center justify-center rounded-full bg-haldi-500 text-[#3B2A06] shadow-[0_10px_26px_rgba(242,179,43,0.45)]">
          <Mic className="w-7 h-7" strokeWidth={2.4} />
        </div>
      </div>

      <div className="mt-3 flex h-3.5 items-center gap-[3px]" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <span key={i} className="flova-voice-bar h-full w-[3px] rounded-full bg-haldi-300" style={{ animationDelay: `${i * 95}ms` }} />
        ))}
      </div>
      <p className="mt-2 font-display text-[12.5px] font-bold leading-snug text-white">
        &ldquo;Earned 1500 repair job, parts 400, lunch 80&rdquo;
      </p>
      <p className="mt-0.5 text-[9.5px] text-brand-100">Listening… in your language</p>
    </div>

    <div className="rounded-[18px] bg-white/10 px-3 py-2 text-[9.5px] leading-snug text-brand-50">
      <span className="font-bold text-haldi-300">Flova</span> I heard 3 entries: ₹1,500 in and ₹480 out. Say &ldquo;yes&rdquo; to save.
    </div>
  </div>
);

const HomeScreenMock: React.FC = () => (
  <div className="relative flex h-full flex-col">
    {/* Curved peacock band with dots */}
    <div
      aria-hidden="true"
      className="absolute -left-6 -right-6 top-0 h-[178px] rounded-b-[50%_36px] bg-brand-700 bg-[radial-gradient(rgba(255,255,255,0.10)_1.2px,transparent_1.4px)] [background-size:12px_12px]"
    />
    <div className="relative flex items-center justify-between px-3.5 pt-2">
      <div>
        <div className="text-[9.5px] text-brand-100">9 Dec</div>
        <div className="font-display text-[16px] font-bold leading-tight text-white">Good morning, Ravi</div>
      </div>
      <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white/35 bg-haldi-500 font-display text-[13px] font-extrabold text-[#3B2A06]">R</div>
    </div>

    <div className="relative mt-2.5 flex gap-2 pl-3.5">
      <div className="w-[88%] shrink-0 rounded-[18px] bg-white p-2.5 shadow-[0_8px_28px_rgba(31,26,20,0.16)]">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[10px] font-semibold text-brand-700">You can spend today</div>
            <div className="mt-0.5 font-display text-[26px] font-extrabold leading-none tabular-nums text-ink">₹420</div>
          </div>
          <div className="flex h-[38px] items-end gap-[3px] pt-1" aria-hidden="true">
            {[18, 26, 12, 30, 22, 34, 28].map((h, i) => (
              <span key={i} className={`w-[5px] rounded-[3px] ${i === 6 ? "bg-brand-700" : "bg-brand-200"}`} style={{ height: `${h}px` }} />
            ))}
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between">
          <span className="rounded-full bg-brand-50 px-2 py-1 text-[9px] font-semibold text-brand-800">Money lasts 5 days</span>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-haldi-50 text-haldi-800" aria-hidden="true">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth={2.4} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H3v6h3l5 4V5zM16 9a4 4 0 010 6" />
            </svg>
          </span>
        </div>
      </div>
      <div className="w-[60%] shrink-0 rounded-[18px] bg-white p-2.5 shadow-[0_8px_28px_rgba(31,26,20,0.16)]">
        <div className="text-[10px] font-semibold text-brand-700">Today</div>
      </div>
    </div>
    <div className="relative mt-2 flex justify-center gap-1.5" aria-hidden="true">
      <span className="h-1.5 w-4 rounded-full bg-haldi-500" />
      <span className="h-1.5 w-1.5 rounded-full bg-line" />
      <span className="h-1.5 w-1.5 rounded-full bg-line" />
    </div>

    <div className="relative mt-2.5 space-y-2 px-3.5">
      <div className="flex items-center gap-2 rounded-[16px] border-[1.5px] border-haldi-200 bg-haldi-50 px-2.5 py-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-haldi-500 text-[#3B2A06]">
          <Mic className="w-3.5 h-3.5" />
        </span>
        <div className="min-w-0">
          <div className="font-display text-[11px] font-bold text-ink">Check in by voice</div>
          <div className="text-[8.5px] text-ink-muted">Count today&apos;s money. It takes 20 seconds.</div>
        </div>
      </div>

      <div className="font-display text-[12px] font-bold text-ink">Useful for you</div>
      <div className="grid grid-cols-2 gap-1.5">
        <div className="relative rounded-[14px] border-[1.5px] border-line bg-white p-2">
          <span className="absolute right-1.5 top-1.5 rounded-full bg-terra-600 px-1.5 py-0.5 text-[7.5px] font-bold text-white">3 days</span>
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-terra-50 text-terra-700" aria-hidden="true">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M7 3v3M17 3v3M4 8h16M5 5h14v15H5z" />
            </svg>
          </span>
          <div className="mt-1 text-[10px] font-bold text-ink">Bills</div>
          <div className="text-[9px] text-ink-muted">Bike EMI <b className="font-display text-ink">₹1,400</b></div>
        </div>
        <div className="rounded-[14px] border-[1.5px] border-line bg-white p-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-haldi-50 text-haldi-700" aria-hidden="true">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 21s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.5-7 10-7 10z" />
            </svg>
          </span>
          <div className="mt-1 text-[10px] font-bold text-ink">My wish</div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-haldi-100">
            <div className="h-full w-[42%] rounded-full bg-haldi-500" />
          </div>
        </div>
        <div className="rounded-[14px] border-[1.5px] border-line bg-white p-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-50 text-brand-700" aria-hidden="true">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v12m0 0l-4-4m4 4l4-4M5 20h14" />
            </svg>
          </span>
          <div className="mt-1 text-[10px] font-bold text-ink">Coming money</div>
          <div className="text-[9px] text-ink-muted">Client <b className="font-display text-ink">₹3,000</b></div>
        </div>
        <div className="rounded-[14px] border-[1.5px] border-line bg-white p-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700" aria-hidden="true">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16 11a4 4 0 10-8 0M4 20a8 8 0 0116 0" />
            </svg>
          </span>
          <div className="mt-1 text-[10px] font-bold text-ink">Udhaar</div>
          <div className="text-[9px] text-ink-muted">Ravi owes <b className="font-display text-ink">₹2,000</b></div>
        </div>
      </div>
    </div>
  </div>
);

const BillsScreenMock: React.FC = () => (
  <div className={`relative flex h-full flex-col px-3.5 pt-2 ${VOICE_BG}`}>
    <VoiceHeader />
    <div className="mt-3 self-end max-w-[85%] rounded-[14px] rounded-br-sm bg-white/15 px-2.5 py-1.5 text-[10px] text-white">
      I have bike EMI coming
    </div>
    <div className="mt-1.5 max-w-[88%] rounded-[14px] rounded-bl-sm bg-white/10 px-2.5 py-1.5 text-[10px] text-brand-50">
      How much is the EMI?
    </div>
    <div className="mt-1.5 self-end rounded-[14px] rounded-br-sm bg-white/15 px-2.5 py-1.5 text-[10px] text-white">5000, due 9th of December</div>

    {/* Review sheet, as in the app */}
    <div className="absolute inset-x-0 bottom-0 rounded-t-[22px] bg-canvas px-3.5 pt-2.5 pb-4 shadow-[0_-10px_30px_rgba(0,0,0,0.25)]">
      <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-line" aria-hidden="true" />
      <div className="font-display text-[14px] font-bold text-ink">Is this right?</div>
      <div className="text-[9px] text-ink-muted">1 entry</div>
      <div className="mt-2 flex items-center gap-2 rounded-[14px] border-[1.5px] border-line bg-white px-2.5 py-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-terra-50 text-terra-700" aria-hidden="true">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M7 3v3M17 3v3M4 8h16M5 5h14v15H5z" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[10.5px] font-bold text-ink">Bike EMI</div>
          <div className="text-[8.5px] text-ink-muted">Bill · due 9 Dec · every month</div>
        </div>
        <span className="font-display text-[13px] font-extrabold tabular-nums text-ink">₹5,000</span>
      </div>
      <div className="mt-2 rounded-[14px] bg-brand-700 py-2 text-center font-display text-[11.5px] font-bold text-white">Yes, save</div>
      <div className="mt-1 text-center text-[8.5px] text-ink-muted">Or tap the mic and say &ldquo;yes, save&rdquo;</div>
    </div>
  </div>
);

const CheckinScreenMock: React.FC = () => (
  <div className="flex h-full flex-col px-3.5 pt-2 pb-3">
    <div className="flex items-center gap-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-700 font-display text-[11px] font-black text-white" aria-hidden="true">F</span>
      <span className="font-display text-[13px] font-black text-brand-800">Cash count</span>
      <div className="ml-auto flex gap-1" aria-hidden="true">
        <span className="h-1 w-3.5 rounded-full bg-brand-700" />
        <span className="h-1 w-3.5 rounded-full bg-brand-700" />
        <span className="h-1 w-3.5 rounded-full bg-brand-700" />
        <span className="h-1 w-3.5 rounded-full bg-brand-700" />
      </div>
    </div>

    <div className="flex flex-1 flex-col justify-center gap-2.5">
      <p className="font-display text-[15px] font-bold leading-[20px] text-ink">
        You have ₹1,200 cash and ₹3,050 in bank. ₹1,500 is someone else&apos;s. So ₹2,750 is yours. Shall I save it?
      </p>
      <div className="divide-y divide-line overflow-hidden rounded-[16px] border-[1.5px] border-line bg-white text-[10px]">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="text-ink-muted">Cash in hand</span>
          <span className="font-semibold tabular-nums text-ink">₹1,200</span>
        </div>
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="text-ink-muted">Bank / UPI</span>
          <span className="font-semibold tabular-nums text-ink">₹3,050</span>
        </div>
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="text-ink-muted">Someone else&apos;s</span>
          <span className="font-semibold tabular-nums text-terra-700">₹1,500</span>
        </div>
        <div className="flex items-center justify-between bg-brand-50 px-2.5 py-1.5">
          <span className="font-semibold text-brand-800">Yours</span>
          <span className="font-display text-[15px] font-extrabold tabular-nums text-ink">₹2,750</span>
        </div>
      </div>
      <p className="self-end rounded-[14px] rounded-br-sm bg-brand-50 px-2.5 py-1.5 text-[10.5px] text-brand-900">Yes, save it</p>
    </div>

    <div className="flex flex-col items-center gap-1.5">
      <div className="w-full rounded-[14px] bg-brand-700 py-2 text-center font-display text-[11.5px] font-bold text-white">Yes, save</div>
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-haldi-500 text-ink shadow-[0_0_0_6px_rgba(242,183,5,0.25)]">
        <Mic className="w-5 h-5" />
      </div>
      <div className="text-[8.5px] text-ink-muted">Listening…</div>
    </div>
  </div>
);

/* Android home screen with Flova's widgets, drawn to the same spec as the real ones
   (light theme: surface #FFFFFF, tiles #F2F2F4, haldi only on the mic). Corners nest:
   card 16px = 8px padding + 8px tile. */
const W = {
  surface: "bg-white shadow-[0_4px_14px_rgba(31,26,20,0.08)]",
  tile: "bg-[#F2F2F4]",
  accent: "bg-[#F2B32B]",
  deep: "bg-[#FDF0D2]",
};

const Icon: React.FC<{ d: string; className?: string }> = ({ d, className = "w-3.5 h-3.5" }) => (
  <svg className={className} fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
);
const PLUS = "M12 5v14M5 12h14";
const SCAN = "M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M9 9h6v6H9z";
const HISTORY = "M3 12a9 9 0 103-6.7L3 8M3 3v5h5M12 7v5l3 2";

const WidgetLabel: React.FC = () => <div className="mt-1 text-center text-[8px] font-medium text-[#3D352B]">Flova</div>;

/** The widgets' raised gold mic: light falling on a dome, a thin bright rim and a soft shadow. */
const MicCircle: React.FC<{ size: string; icon: string }> = ({ size, icon }) => (
  <span
    className={`flex items-center justify-center rounded-full bg-[linear-gradient(180deg,#FAD06A_0%,#F2B32B_50%,#D99A12_100%)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.35),0_3px_8px_rgba(31,26,20,0.14)] text-[#3B2A06] ${size}`}
  >
    <Mic className={icon} strokeWidth={2.4} />
  </span>
);

const WidgetsScreenMock: React.FC = () => (
  <div className="flex h-full flex-col bg-[radial-gradient(130%_80%_at_25%_0%,#F1E9DB_0%,#E8DDCB_55%,#DDD0BA_100%)] px-3 pt-3 pb-3 text-[#111113]">
    {/* Clock, like a home screen */}
    <div className="px-1">
      <div className="font-display text-[34px] font-light leading-none tabular-nums">9:41</div>
      <div className="mt-1 text-[9.5px] text-[#5E554A]">Wed, 24 Dec</div>
    </div>

    <div className="mt-4 grid grid-cols-2 gap-3">
      {/* Speak (2x2) */}
      <div>
        <div className={`flex aspect-square flex-col rounded-[16px] ${W.surface} p-2.5`}>
          <div className="flex flex-1 justify-end">
            <MicCircle size="h-[30px] w-[30px]" icon="w-[15px] h-[15px]" />
          </div>
          <div className="font-display text-[17px] font-semibold leading-none">Speak</div>
          <div className="mt-1 text-[7.5px] leading-[10px] text-[#7A7A7F]">Tap and say what you spent</div>
        </div>
        <WidgetLabel />
      </div>

      {/* Quick actions (2x2) */}
      <div>
        <div className={`grid aspect-square grid-cols-2 gap-[5px] rounded-[16px] ${W.surface} p-2`}>
          <span className={`flex items-center justify-center rounded-[8px] ${W.accent} text-[#3B2A06]`}>
            <Mic className="w-4 h-4" strokeWidth={2.4} />
          </span>
          <span className={`flex items-center justify-center rounded-[8px] ${W.deep} text-[#A8730A]`}>
            <Icon d={PLUS} className="w-4 h-4" />
          </span>
          <span className={`flex items-center justify-center rounded-[8px] ${W.tile}`}>
            <Icon d={SCAN} className="w-4 h-4" />
          </span>
          <span className={`flex items-center justify-center rounded-[8px] ${W.tile}`}>
            <Icon d={HISTORY} className="w-4 h-4" />
          </span>
        </div>
        <WidgetLabel />
      </div>
    </div>

    {/* Quick actions (4x2) */}
    <div className="mt-3">
      <div className={`flex h-[96px] gap-[5px] rounded-[16px] ${W.surface} p-2`}>
        <div className={`flex flex-1 flex-col rounded-[8px] ${W.tile} p-2`}>
          <div className="flex flex-1 justify-end">
            <MicCircle size="h-[24px] w-[24px]" icon="w-3 h-3" />
          </div>
          <div className="font-display text-[15px] font-semibold leading-none">Speak</div>
          <div className="mt-1 text-[7px] text-[#7A7A7F]">Say what you spent</div>
        </div>
        <div className="flex flex-1 flex-col gap-[5px]">
          <div className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[8px] ${W.tile}`}>
            <Icon d={PLUS} className="w-3.5 h-3.5 text-[#A8730A]" />
            <span className="text-[7.5px] font-semibold">Add</span>
          </div>
          <div className="flex flex-1 gap-[5px]">
            <div className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[8px] ${W.tile}`}>
              <Icon d={SCAN} className="w-3 h-3" />
              <span className="text-[7px] font-semibold">Receipt</span>
            </div>
            <div className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[8px] ${W.tile}`}>
              <Icon d={HISTORY} className="w-3 h-3" />
              <span className="text-[7px] font-semibold">History</span>
            </div>
          </div>
        </div>
      </div>
      <WidgetLabel />
    </div>

    {/* Page dots and dock */}
    <div className="mt-auto">
      <div className="mb-2.5 flex justify-center gap-1.5" aria-hidden="true">
        <span className="h-1.5 w-1.5 rounded-full bg-[#1F1A14]/25" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#1F1A14]/70" />
        <span className="h-1.5 w-1.5 rounded-full bg-[#1F1A14]/25" />
      </div>
      <div className="grid grid-cols-4 gap-3 px-2" aria-hidden="true">
        {["M3 5h18v12H8l-5 4V5z", "M5 4h4l2 5-3 2a11 11 0 005 5l2-3 5 2v4a2 2 0 01-2 2A17 17 0 013 6a2 2 0 012-2z", "M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z", "M4 8h3l2-3h6l2 3h3v11H4zM12 11a3 3 0 100 6 3 3 0 000-6z"].map((d) => (
          <span key={d} className="flex aspect-square items-center justify-center rounded-[12px] border border-[#1F1A14]/20 bg-white/50 text-[#3D352B]">
            <Icon d={d} className="w-4 h-4" />
          </span>
        ))}
      </div>
    </div>
  </div>
);
