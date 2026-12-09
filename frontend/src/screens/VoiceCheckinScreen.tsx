// Check-in by voice. FLOVA asks, in the person's language, how much cash is in hand, how much is in the
// bank / UPI and (for people who carry it) how much belongs to others. It reads back the total and saves
// only after a "yes". It starts talking as soon as it opens: right after onboarding, or from Home.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  EMPTY_CHECKIN,
  checkinLines,
  checkinQuestion,
  checkinSteps,
  nextCheckinStep,
  ownMoney,
  readCheckinAnswer,
  readCheckinChange,
  savedCheckinLang,
  type CheckinAnswers,
  type CheckinStep,
} from "../checkin/voiceCheckin";
import { useDataVersion } from "../data/DataVersionProvider";
import { useLatestCheckin } from "../data/useLatestCheckin";
import { formatINR } from "../lib/money";
import { readYesNo, stripEcho, type OnbLang } from "../onboarding/voiceOnboarding";
import { useProfile } from "../profile/useProfile";
import { createTtsController } from "../services/tts";
import { Splash, cx } from "../ui/kit";
import { IconCheck, IconKeyboard, IconMic } from "../ui/icons";
import { useSpeechToText } from "../voice/useSpeechToText";

const LANG_KEY = "flova.voiceLanguage";

const UI: Record<OnbLang, { title: string; listening: string; speaking: string; tap: string; type: string; send: string; later: string; save: string; saving: string; cash: string; bank: string; held: string; yours: string; form: string }> = {
  en: { title: "Cash count", listening: "Listening…", speaking: "FLOVA is speaking", tap: "Tap the mic and answer", type: "Type instead", send: "Send", later: "Later", save: "Yes, save", saving: "Saving…", cash: "Cash in hand", bank: "Bank / UPI", held: "Someone else's", yours: "Yours", form: "Use the form" },
  hi: { title: "पैसे गिनें", listening: "सुन रहा हूँ…", speaking: "FLOVA बोल रहा है", tap: "माइक दबाकर जवाब दीजिए", type: "लिखकर बताएं", send: "भेजें", later: "बाद में", save: "हाँ, सेव करें", saving: "सेव हो रहा है…", cash: "हाथ में कैश", bank: "बैंक / UPI", held: "किसी और का", yours: "आपका", form: "फॉर्म भरें" },
  kn: { title: "ಹಣ ಎಣಿಕೆ", listening: "ಕೇಳ್ತಿದ್ದೀನಿ…", speaking: "FLOVA ಮಾತಾಡ್ತಿದೆ", tap: "ಮೈಕ್ ಒತ್ತಿ ಉತ್ತರಿಸಿ", type: "ಟೈಪ್ ಮಾಡಿ", send: "ಕಳುಹಿಸಿ", later: "ಆಮೇಲೆ", save: "ಹೌದು, ಉಳಿಸಿ", saving: "ಉಳಿಸುತ್ತಿದೆ…", cash: "ಕೈಯಲ್ಲಿ ಕ್ಯಾಶ್", bank: "ಬ್ಯಾಂಕ್ / UPI", held: "ಬೇರೆಯವರದ್ದು", yours: "ನಿಮ್ಮದು", form: "ಫಾರ್ಮ್ ಬಳಸಿ" },
  ta: { title: "பண எண்ணிக்கை", listening: "கேட்கிறேன்…", speaking: "FLOVA பேசுகிறது", tap: "மைக்கை அழுத்தி பதில் சொல்லுங்கள்", type: "டைப் செய்யுங்கள்", send: "அனுப்பு", later: "பிறகு", save: "ஆமாம், சேமி", saving: "சேமிக்கிறது…", cash: "கையில் பணம்", bank: "வங்கி / UPI", held: "வேறு ஒருவருடையது", yours: "உங்களுடையது", form: "படிவம்" },
  te: { title: "డబ్బు లెక్క", listening: "వింటున్నాను…", speaking: "FLOVA మాట్లాడుతోంది", tap: "మైక్ నొక్కి జవాబు చెప్పండి", type: "టైప్ చేయండి", send: "పంపు", later: "తర్వాత", save: "అవును, సేవ్ చేయి", saving: "సేవ్ అవుతోంది…", cash: "చేతిలో క్యాష్", bank: "బ్యాంక్ / UPI", held: "వేరేవాళ్లది", yours: "మీది", form: "ఫారం వాడండి" },
};

function storedLang(): OnbLang {
  try {
    return savedCheckinLang(localStorage.getItem(LANG_KEY));
  } catch {
    return "en";
  }
}

export function VoiceCheckinScreen() {
  const navigate = useNavigate();
  const { bump } = useDataVersion();
  const { profile, loading: profileLoading } = useProfile();
  const { add } = useLatestCheckin();
  const speech = useSpeechToText();
  const ttsRef = useRef<ReturnType<typeof createTtsController> | null>(null);
  if (!ttsRef.current) ttsRef.current = createTtsController();

  const first = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("first") === "1";
  const [lang] = useState<OnbLang>(storedLang);
  const asksHeld = !!profile?.handles_cod;
  const [step, setStep] = useState<CheckinStep>("cash");
  const [answers, setAnswers] = useState<CheckinAnswers>(EMPTY_CHECKIN);
  const [said, setSaid] = useState("");
  const [heard, setHeard] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [typing, setTyping] = useState(!speech.supported);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const handledRef = useRef("");
  const aliveRef = useRef(true);
  const startedRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      ttsRef.current?.stop();
      speech.reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const listen = useCallback(() => {
    if (!speech.supported || !aliveRef.current) return;
    handledRef.current = "";
    speech.start(lang, { silenceMs: 1100, maxSeconds: 20, noSpeechMs: 8000, quiet: true });
  }, [speech, lang]);

  /** Say a line, then open the mic for the answer. */
  const say = useCallback(
    async (text: string, thenListen = true) => {
      speech.reset();
      setSaid(text);
      setSpeaking(true);
      await ttsRef.current!.speak(text, lang);
      if (!aliveRef.current) return;
      setSpeaking(false);
      // Let the speaker finish its last word before the mic opens, or FLOVA hears itself.
      if (thenListen) setTimeout(() => aliveRef.current && listen(), 600);
    },
    [listen, speech, lang]
  );

  // Start talking as soon as the profile is known (it decides whether "someone else's money" is asked).
  useEffect(() => {
    if (profileLoading || startedRef.current) return;
    startedRef.current = true;
    const L = checkinLines(lang);
    void say(`${first ? L.introFirst : L.intro} ${L.cash}`);
  }, [profileLoading, lang, first, say]);

  function goTo(next: CheckinStep, a: CheckinAnswers) {
    setStep(next);
    setHeard("");
    void say(checkinQuestion(next, lang, a));
  }

  async function finish(a: CheckinAnswers) {
    if (saving) return;
    setSaving(true);
    setSaveErr(null);
    try {
      await add({ cash: a.cash ?? 0, bank: a.bank ?? 0, notMine: a.held ?? 0 });
      bump();
      await say(checkinLines(lang).saved, false);
      navigate("/app", { replace: true });
    } catch (er) {
      setSaveErr(er instanceof Error ? er.message : "Could not save");
      setSaving(false);
    }
  }

  function handleReply(text: string) {
    const reply = text.trim();
    if (!reply || saving) return;
    setHeard(reply);
    const L = checkinLines(lang);

    if (step === "summary") {
      const target = readCheckinChange(reply);
      const yn = readYesNo(reply);
      if (yn === true && !target) return void finish(answers);
      if (target) return goTo(target, answers);
      if (yn === false) return void say(L.change);
      return void say(L.confirmRetry);
    }

    const r = readCheckinAnswer(step, reply, answers);
    if (r.ok) {
      setAnswers(r.answers);
      return goTo(nextCheckinStep(step, asksHeld, r.answers), r.answers);
    }
    void say(r.tooMuch ? L.tooMuchHeld : L.retry[step]);
  }

  // A finished spoken reply. Use the whole reply when it already answers; strip echoed question words
  // only when it does not.
  useEffect(() => {
    if (speech.status !== "done") return;
    const t = speech.finalText.trim();
    if (!t || handledRef.current === t) return;
    handledRef.current = t;
    const cut = stripEcho(t, said);
    const whole = step === "summary" || readCheckinAnswer(step, t, answers).ok;
    handleReply(whole || cut === t ? t : cut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speech.status, speech.finalText]);

  if (profileLoading) return <Splash />;

  const steps = checkinSteps(asksHeld);
  const at = Math.max(0, steps.indexOf(step));
  const listening = speech.status === "listening";
  const ui = UI[lang];
  const bubble = listening ? `${speech.finalText} ${speech.interim}`.trim() : heard;
  const rows: Array<[CheckinStep, string, number | null]> = [
    ["cash", ui.cash, answers.cash],
    ["bank", ui.bank, answers.bank],
    ...(asksHeld ? ([["held", ui.held, answers.held]] as Array<[CheckinStep, string, number | null]>) : []),
  ];

  return (
    <div className="flova-app min-h-dvh bg-canvas text-ink antialiased">
      <div className="mx-auto min-h-dvh w-full max-w-[480px] bg-canvas px-5 pt-[calc(env(safe-area-inset-top)+20px)] pb-[calc(env(safe-area-inset-bottom)+20px)] flex flex-col">
        <header className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="w-9 h-9 rounded-xl object-contain" />
          <span className="font-display text-[20px] font-black text-brand-800">{ui.title}</span>
          <div className="ml-auto flex gap-1.5" aria-label={`Question ${at + 1} of ${steps.length}`}>
            {steps.map((s, i) => (
              <span key={s} className={cx("h-1.5 rounded-full transition-all", i <= at ? "w-5 bg-brand-700" : "w-1.5 bg-line")} />
            ))}
          </div>
        </header>

        <main className="flex-1 flex flex-col justify-center py-8 gap-5">
          <p aria-live="polite" className="font-display text-[26px] leading-[34px] font-bold text-ink">
            {said}
          </p>

          {step === "summary" ? (
            <div className="rounded-[22px] bg-white border-[1.5px] border-line divide-y divide-line overflow-hidden">
              {rows.map(([target, label, value]) => (
                <button key={target} type="button" onClick={() => goTo(target, answers)} className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-canvas">
                  <span className="text-[14px] text-ink-muted">{label}</span>
                  <span className="text-[16px] font-semibold text-ink tabular-nums">{formatINR(value ?? 0)}</span>
                </button>
              ))}
              <div className="px-4 py-3 flex items-center justify-between gap-3 bg-brand-50">
                <span className="text-[14px] font-semibold text-brand-800">{ui.yours}</span>
                <span className="font-display text-[22px] font-extrabold text-ink tabular-nums">{formatINR(ownMoney(answers))}</span>
              </div>
            </div>
          ) : null}

          {bubble ? (
            <p className="self-end max-w-[85%] rounded-[18px] rounded-br-md bg-brand-50 px-4 py-2.5 text-[17px] text-brand-900">{bubble}</p>
          ) : null}

          {saveErr ? <p className="text-[14px] text-terra-700">{saveErr}</p> : null}
        </main>

        <footer className="flex flex-col items-center gap-3">
          {step === "summary" ? (
            <button type="button" disabled={saving} onClick={() => void finish(answers)} className="w-full min-h-[56px] rounded-[20px] bg-brand-700 text-white font-display text-[18px] font-bold flex items-center justify-center gap-2 disabled:opacity-60">
              <IconCheck size={20} strokeWidth={3} /> {saving ? ui.saving : ui.save}
            </button>
          ) : null}

          {typing ? (
            <form
              className="w-full flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!typed.trim()) return;
                ttsRef.current?.stop();
                speech.reset();
                handleReply(typed);
                setTyped("");
              }}
            >
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label={said}
                inputMode={step === "summary" ? "text" : "decimal"}
                className="flex-1 min-w-0 h-[52px] rounded-[16px] border-[1.5px] border-line bg-white px-4 text-[17px] outline-none focus:border-brand-700"
              />
              <button type="submit" className="h-[52px] px-5 rounded-[16px] bg-brand-700 text-white font-bold">
                {ui.send}
              </button>
            </form>
          ) : null}

          {speech.supported ? (
            <button
              type="button"
              aria-label={listening ? ui.listening : ui.tap}
              onClick={() => {
                if (listening) return speech.stop();
                ttsRef.current?.stop();
                setSpeaking(false);
                listen();
              }}
              className={cx(
                "w-[76px] h-[76px] rounded-full flex items-center justify-center transition-all active:scale-95",
                listening ? "bg-haldi-500 text-ink shadow-[0_0_0_10px_rgba(242,183,5,0.25)]" : "bg-brand-700 text-white"
              )}
            >
              <IconMic size={30} />
            </button>
          ) : null}
          <p className="text-[14px] text-ink-muted min-h-[20px]">{listening ? ui.listening : speaking ? ui.speaking : ui.tap}</p>

          <div className="flex items-center gap-5 text-[15px] font-semibold text-brand-800">
            {!typing ? (
              <button type="button" onClick={() => setTyping(true)} className="inline-flex items-center gap-1.5 min-h-[40px]">
                <IconKeyboard size={17} /> {ui.type}
              </button>
            ) : null}
            <Link to="/checkin" replace className="min-h-[40px] inline-flex items-center">
              {ui.form}
            </Link>
            <button type="button" onClick={() => navigate("/app", { replace: true })} className="min-h-[40px]">
              {ui.later}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
