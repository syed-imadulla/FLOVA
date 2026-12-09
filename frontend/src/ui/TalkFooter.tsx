// The bottom of the spoken conversations (onboarding, voice check-in). Same on every phone: it stays
// pinned above the gesture bar and, while typing, above the keyboard. Speaking shows one big mic;
// typing shows a text box with a small mic beside it (and the mic never opens on its own).
import type { ReactNode } from "react";
import { cx } from "./kit";
import { IconKeyboard, IconMic } from "./icons";

export interface TalkFooterProps {
  typing: boolean;
  micSupported: boolean;
  listening: boolean;
  speaking: boolean;
  typed: string;
  inputLabel: string;
  inputMode?: "text" | "decimal";
  labels: { listening: string; speaking: string; tap: string; type: string; speak: string; send: string };
  onTyped: (v: string) => void;
  onSubmit: () => void;
  onMic: () => void;
  onTypeMode: () => void;
  onSpeakMode: () => void;
  /** A main action above the controls (for example "Yes, save" on the summary). */
  primary?: ReactNode;
  /** Small links after "Type instead" (Skip, Later, Use the form…). */
  links?: ReactNode;
}

export function TalkFooter(p: TalkFooterProps) {
  return (
    <footer className="shrink-0 flex flex-col items-center gap-2.5 pt-2 pb-[calc(var(--sab)+12px)]">
      {p.primary}

      {p.typing ? (
        <form
          className="w-full flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            p.onSubmit();
          }}
        >
          <input
            value={p.typed}
            onChange={(e) => p.onTyped(e.target.value)}
            aria-label={p.inputLabel}
            inputMode={p.inputMode ?? "text"}
            autoFocus
            className="flex-1 min-w-0 h-[52px] rounded-[16px] border-[1.5px] border-line bg-white px-4 text-[17px] outline-none focus:border-brand-700"
          />
          <button type="submit" className="h-[52px] px-4 rounded-[16px] bg-brand-700 text-white font-bold shrink-0">
            {p.labels.send}
          </button>
          {p.micSupported ? (
            <button
              type="button"
              aria-label={p.labels.speak}
              onClick={p.onSpeakMode}
              className="h-[52px] w-[52px] shrink-0 rounded-[16px] border-[1.5px] border-line bg-white text-brand-800 flex items-center justify-center"
            >
              <IconMic size={22} />
            </button>
          ) : null}
        </form>
      ) : (
        <>
          {p.micSupported ? (
            <button
              type="button"
              aria-label={p.listening ? p.labels.listening : p.labels.tap}
              onClick={p.onMic}
              className={cx(
                "w-[72px] h-[72px] rounded-full flex items-center justify-center transition-all active:scale-95",
                p.listening ? "bg-haldi-500 text-ink shadow-[0_0_0_10px_rgba(242,183,5,0.25)]" : "bg-brand-700 text-white"
              )}
            >
              <IconMic size={30} />
            </button>
          ) : null}
          <p className="text-[14px] text-ink-muted min-h-[20px]" aria-live="polite">
            {p.listening ? p.labels.listening : p.speaking ? p.labels.speaking : p.labels.tap}
          </p>
        </>
      )}

      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[15px] font-semibold text-brand-800">
        {!p.typing ? (
          <button type="button" onClick={p.onTypeMode} className="inline-flex items-center gap-1.5 min-h-[44px]">
            <IconKeyboard size={17} /> {p.labels.type}
          </button>
        ) : null}
        {p.links}
      </div>
    </footer>
  );
}
