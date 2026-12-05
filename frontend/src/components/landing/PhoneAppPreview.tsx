import React from "react";

export type PhoneScreenMode = "voice" | "home" | "bills" | "checkin";

interface PhoneAppPreviewProps {
  mode: PhoneScreenMode;
  compact?: boolean;
}

/** Fixed-dimension phone frame rendering actual FLOVA app screens without layout shifts. */
export const PhoneAppPreview: React.FC<PhoneAppPreviewProps> = ({ mode, compact = false }) => {
  return (
    <div
      className={`flex flex-col rounded-[2.2rem] border-[8px] border-[#16181D] bg-[#F6F7F4] text-[#111827] shadow-[0_24px_60px_rgba(22,24,29,0.18)] overflow-hidden select-none shrink-0 ${
        compact ? "w-[252px] h-[504px]" : "w-[272px] h-[544px]"
      }`}
    >
      {/* Top status bar + speaker notch */}
      <div className="bg-[#F6F7F4] px-5 pt-2.5 pb-1.5 flex items-center justify-between text-[10px] font-semibold text-[#6B7280] shrink-0">
        <span className="tabular-nums">9:41</span>
        <span className="w-16 h-3.5 rounded-full bg-[#16181D]" aria-hidden="true" />
        <span className="tabular-nums">5G</span>
      </div>

      {/* Screen body: fixed flex-1 height so switching screens never resizes the phone */}
      <div key={mode} className="flova-phone-flip flex-1 overflow-hidden px-3.5 pb-3 pt-1 flex flex-col justify-between">
        {mode === "voice" && <VoiceScreenMock />}
        {mode === "home" && <HomeScreenMock />}
        {mode === "bills" && <BillsScreenMock />}
        {mode === "checkin" && <CheckinScreenMock />}
      </div>

      {/* Bottom app nav bar (mirrors AppLayout.tsx: Home, Activity, Center Mic FAB, Insights, More) */}
      <div className="relative bg-white/95 border-t border-[#E7E9E4] px-1.5 pt-1.5 pb-1.5 grid grid-cols-5 items-end text-center text-[8.5px] font-semibold text-[#6B7280] shrink-0">
        <div className={`flex flex-col items-center gap-0.5 ${mode === "home" || mode === "checkin" ? "text-[#0B6E41] font-bold" : ""}`}>
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z" />
          </svg>
          <span>Home</span>
        </div>
        <div className="flex flex-col items-center gap-0.5">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
          </svg>
          <span>Activity</span>
        </div>
        <div className="flex justify-center">
          <div
            className={`-mt-4 mb-0.5 flex h-9 w-9 items-center justify-center rounded-full text-white shadow-md ring-3 ring-white ${
              mode === "voice" ? "bg-[#084C2E]" : "bg-[#0B6E41]"
            }`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
            </svg>
          </div>
        </div>
        <div className="flex flex-col items-center gap-0.5">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 19h16M7 16V9m5 7V5m5 11v-4" />
          </svg>
          <span>Insights</span>
        </div>
        <div className={`flex flex-col items-center gap-0.5 ${mode === "bills" ? "text-[#0B6E41] font-bold" : ""}`}>
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h.01M12 12h.01M19 12h.01" />
          </svg>
          <span>More</span>
        </div>
      </div>
    </div>
  );
};

const VoiceScreenMock: React.FC = () => (
  <div className="flex flex-col gap-2 h-full justify-between">
    <div>
      <div className="text-[14px] font-extrabold text-[#111827]">Add by voice</div>
      <div className="text-[10px] text-[#6B7280]">Speak in your language. Review before saving.</div>
    </div>

    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#E7E9E4]/70 text-[10.5px] font-bold">
      <div className="rounded-lg bg-white text-[#111827] py-1 text-center shadow-xs">Voice</div>
      <div className="rounded-lg text-[#6B7280] py-1 text-center">Type</div>
    </div>

    <div className="flex gap-1.5 overflow-hidden text-[9.5px] font-semibold">
      <span className="px-2.5 py-1 rounded-full bg-[#0B6E41] text-white">Auto</span>
      <span className="px-2.5 py-1 rounded-full bg-white border border-[#E7E9E4] text-[#374151]">English</span>
      <span className="px-2.5 py-1 rounded-full bg-white border border-[#E7E9E4] text-[#374151]">हिंदी</span>
      <span className="px-2.5 py-1 rounded-full bg-white border border-[#E7E9E4] text-[#374151]">ಕನ್ನಡ</span>
    </div>

    <div className="bg-white rounded-2xl border border-[#E7E9E4] p-3 flex flex-col items-center text-center">
      <div className="relative w-20 h-20 flex items-center justify-center">
        <span className="absolute inset-0 rounded-full bg-[#D3EEDD] animate-pulseRing" aria-hidden="true" />
        <div className="relative w-16 h-16 rounded-full bg-[#0B6E41] text-white flex items-center justify-center shadow-[0_8px_20px_rgba(11,110,65,0.32)]">
          <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
          </svg>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-[2.5px] h-3" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <span
            key={i}
            className="w-[2.5px] h-full rounded-full bg-[#0B6E41] flova-voice-bar"
            style={{ animationDelay: `${i * 95}ms` }}
          />
        ))}
      </div>

      <p className="mt-1.5 text-[10.5px] font-semibold text-[#111827]">
        &ldquo;Earned 1200 Swiggy, petrol 200, lunch 80&rdquo;
      </p>
      <p className="text-[9.5px] text-[#6B7280] mt-0.5">3 items staged for /add review</p>
    </div>

    <div className="w-full rounded-xl border border-[#E7E9E4] bg-white py-1.5 text-center text-[11px] font-bold text-[#111827] shadow-xs">
      Tell me your day
    </div>

    <div className="flex gap-1.5 overflow-hidden">
      <span className="px-2.5 py-1 rounded-full bg-[#EAF6EF] border border-[#A8DCBC] text-[9.5px] font-semibold text-[#0A5434]">
        How did my day go?
      </span>
      <span className="px-2.5 py-1 rounded-full bg-white border border-[#E7E9E4] text-[9.5px] font-medium text-[#374151]">
        Earned today?
      </span>
    </div>
  </div>
);

const HomeScreenMock: React.FC = () => (
  <div className="flex flex-col gap-2 h-full">
    <div className="flex items-center justify-between">
      <div>
        <div className="text-[9.5px] text-[#6B7280]">Today, Sat 5 Dec</div>
        <div className="text-[13.5px] font-extrabold text-[#111827] leading-tight">Hi, Ravi 👋</div>
      </div>
      <div className="w-7 h-7 rounded-full bg-[#0B6E41] text-white text-[11px] font-bold flex items-center justify-center">
        R
      </div>
    </div>

    <div className="rounded-2xl bg-[#EAF6EF] border border-[#A8DCBC] p-2.5 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-[#0A5434]">Safe-to-Spend</span>
        <span className="px-2 py-0.5 rounded-full bg-white/85 text-[#0A5434] text-[8.5px] font-bold">
          This week
        </span>
      </div>
      <div className="text-[22px] leading-none font-black text-[#111827] font-mono tabular-nums">₹2,750</div>
      <div className="flex items-center justify-between pt-1.5 border-t border-[#A8DCBC]/60 text-[9px]">
        <span className="text-[#374151]">
          Confirmed: <strong className="font-mono text-[#0A5434]">₹4,250</strong>
        </span>
        <span className="font-mono font-bold text-[#92400E]">COD ₹1,500 held</span>
      </div>
    </div>

    <div className="rounded-xl bg-white border border-[#E7E9E4] p-2.5 space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[9.5px] font-semibold text-[#6B7280]">FLOVA Advisor</span>
        <span className="px-1.5 py-0.5 rounded-full bg-[#EAF6EF] text-[#0B6E41] text-[8.5px] font-bold">
          Healthy
        </span>
      </div>
      <div className="text-[10px] font-bold text-[#111827] leading-snug">
        Keep ₹1,400 aside for Thursday&apos;s Bike EMI
      </div>
      <div className="text-[9px] text-[#6B7280] leading-tight">
        5 days runway covered before Friday payout.
      </div>
    </div>

    <div className="grid grid-cols-2 gap-1.5 text-[9.5px] font-semibold text-[#111827]">
      <div className="rounded-xl bg-white border border-[#E7E9E4] px-2 py-2 flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-md bg-[#EAF6EF] text-[#0B6E41] flex items-center justify-center shrink-0">
          <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
          </svg>
        </span>
        <span>Tell me day</span>
      </div>
      <div className="rounded-xl bg-white border border-[#E7E9E4] px-2 py-2 flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-md bg-[#EAF6EF] text-[#0B6E41] flex items-center justify-center shrink-0">
          <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m-7-7h14" />
          </svg>
        </span>
        <span>By voice</span>
      </div>
      <div className="rounded-xl bg-white border border-[#E7E9E4] px-2 py-2 flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-md bg-[#EAF6EF] text-[#0B6E41] flex items-center justify-center shrink-0">
          <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16v12H4z" />
          </svg>
        </span>
        <span>Scan bill</span>
      </div>
      <div className="rounded-xl bg-white border border-[#E7E9E4] px-2 py-2 flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-md bg-[#EAF6EF] text-[#0B6E41] flex items-center justify-center shrink-0">
          <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 7h18v12H3z" />
          </svg>
        </span>
        <span>Check-in</span>
      </div>
    </div>

    <div className="mt-auto rounded-xl bg-white border border-[#E7E9E4] px-2.5 py-2 flex items-center justify-between text-[9.5px]">
      <div>
        <div className="font-bold text-[#111827]">Pending payouts</div>
        <div className="text-[8.5px] text-[#6B7280]">Not counted in cash yet</div>
      </div>
      <span className="font-mono font-bold tabular-nums text-[#92400E]">₹1,850</span>
    </div>
  </div>
);

const BillsScreenMock: React.FC = () => (
  <div className="flex flex-col gap-2 h-full justify-between">
    <div>
      <div className="text-[14px] font-extrabold text-[#111827]">Bills &amp; debts</div>
      <div className="text-[10px] text-[#6B7280]">Planned payments FLOVA keeps aside for</div>
    </div>

    <div className="rounded-xl bg-[#EAF6EF] border border-[#A8DCBC] p-2 text-[9.5px] text-[#0A5434] leading-snug">
      FLOVA heard: &ldquo;Rent 3000 every month on the 5th&rdquo;. Check and tap Save.
    </div>

    <div className="rounded-2xl bg-white border border-[#E7E9E4] p-2.5 space-y-2 text-[10.5px] flex-1 flex flex-col justify-between">
      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#F6F7F4] text-[9.5px] font-bold">
        <div className="rounded-md bg-white py-1 text-center shadow-xs">Bill</div>
        <div className="rounded-md py-1 text-center text-[#6B7280]">Debt / EMI</div>
      </div>

      <div>
        <div className="text-[9px] text-[#6B7280] font-semibold mb-0.5">Name</div>
        <div className="rounded-lg border border-[#E7E9E4] px-2.5 py-1 font-semibold text-[#111827]">Rent</div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="text-[9px] text-[#6B7280] font-semibold mb-0.5">Amount</div>
          <div className="rounded-lg border border-[#E7E9E4] px-2.5 py-1 font-mono font-bold tabular-nums">₹3,000</div>
        </div>
        <div>
          <div className="text-[9px] text-[#6B7280] font-semibold mb-0.5">Due on</div>
          <div className="rounded-lg border border-[#E7E9E4] px-2.5 py-1 font-mono tabular-nums">05 Jan</div>
        </div>
      </div>

      <div>
        <div className="text-[9px] text-[#6B7280] font-semibold mb-0.5">Repeats</div>
        <div className="rounded-lg border border-[#E7E9E4] px-2.5 py-1 font-semibold text-[#0B6E41]">Every month</div>
      </div>

      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <div className="rounded-lg border border-[#E7E9E4] py-1.5 text-center font-semibold text-[#374151]">Cancel</div>
        <div className="rounded-lg bg-[#0B6E41] py-1.5 text-center font-bold text-white">Save</div>
      </div>
    </div>
  </div>
);

const CheckinScreenMock: React.FC = () => (
  <div className="flex flex-col gap-2.5 h-full">
    <div>
      <div className="text-[14px] font-extrabold text-[#111827]">Check in your balance</div>
      <div className="text-[10px] text-[#6B7280]">10-second reality check · pure integer paise</div>
    </div>

    <div className="rounded-2xl bg-white border border-[#E7E9E4] p-3 space-y-2.5 text-[10.5px]">
      <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-2">
        <span className="text-[#374151] font-medium">Wallet cash</span>
        <span className="font-mono font-bold tabular-nums text-[#111827]">₹1,200</span>
      </div>
      <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-2">
        <span className="text-[#374151] font-medium">Bank balance</span>
        <span className="font-mono font-bold tabular-nums text-[#111827]">₹3,050</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[#92400E] font-medium">Customer COD (not mine)</span>
        <span className="font-mono font-bold tabular-nums text-[#92400E]">−₹1,500</span>
      </div>
    </div>

    <div className="rounded-2xl bg-[#0B6E41] text-white p-3 space-y-1">
      <div className="text-[10px] font-semibold text-emerald-200">Verified personal baseline</div>
      <div className="text-xl font-black font-mono tabular-nums">₹2,750</div>
      <div className="text-[9.5px] text-emerald-100">COD isolated · zero bank password needed</div>
    </div>

    <div className="rounded-xl bg-white border border-[#E7E9E4] p-2.5 text-[9.5px] text-[#374151]">
      Weekly payouts stay separate until settled in your bank.
    </div>

    <div className="mt-auto rounded-xl bg-[#0B6E41] py-2 text-center text-[10.5px] font-bold text-white shadow-xs">
      Save cash baseline
    </div>
  </div>
);
