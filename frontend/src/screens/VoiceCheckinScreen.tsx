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
import { IconCheck } from "../ui/icons";
import { TalkFooter } from "../ui/TalkFooter";
import { useSpeechToText } from "../voice/useSpeechToText";

const LANG_KEY = "flova.voiceLanguage";

const UI: Record<OnbLang, { title: string; listening: string; speaking: string; tap: string; type: string; speak: string; send: string; later: string; save: string; saving: string; cash: string; bank: string; held: string; yours: string; form: string }> = {
  en: { title: "Cash count", listening: "Listening…", speaking: "FLOVA is speaking", tap: "Tap the mic and answer", type: "Type instead", speak: "Speak instead", send: "Send", later: "Later", save: "Yes, save", saving: "Saving…", cash: "Cash in hand", bank: "Bank / UPI", held: "Someone else's", yours: "Yours", form: "Use the form" },
  hi: { title: "पैसे गिनें", listening: "सुन रहा हूँ…", speaking: "FLOVA बोल रहा है", tap: "माइक दबाकर जवाब दीजिए", type: "लिखकर बताएं", speak: "बोलकर बताएं", send: "भेजें", later: "बाद में", save: "हाँ, सेव करें", saving: "सेव हो रहा है…", cash: "हाथ में कैश", bank: "बैंक / UPI", held: "किसी और का", yours: "आपका", form: "फॉर्म भरें" },
  kn: { title: "ಹಣ ಎಣಿಕೆ", listening: "ಕೇಳ್ತಿದ್ದೀನಿ…", speaking: "FLOVA ಮಾತಾಡ್ತಿದೆ", tap: "ಮೈಕ್ ಒತ್ತಿ ಉತ್ತರಿಸಿ", type: "ಟೈಪ್ ಮಾಡಿ", speak: "ಮಾತಾಡಿ", send: "ಕಳುಹಿಸಿ", later: "ಆಮೇಲೆ", save: "ಹೌದು, ಉಳಿಸಿ", saving: "ಉಳಿಸುತ್ತಿದೆ…", cash: "ಕೈಯಲ್ಲಿ ಕ್ಯಾಶ್", bank: "ಬ್ಯಾಂಕ್ / UPI", held: "ಬೇರೆಯವರದ್ದು", yours: "ನಿಮ್ಮದು", form: "ಫಾರ್ಮ್ ಬಳಸಿ" },
  ta: { title: "பண எண்ணிக்கை", listening: "கேட்கிறேன்…", speaking: "FLOVA பேசுகிறது", tap: "மைக்கை அழுத்தி பதில் சொல்லுங்கள்", type: "டைப் செய்யுங்கள்", speak: "பேசுங்கள்", send: "அனுப்பு", later: "பிறகு", save: "ஆமாம், சேமி", saving: "சேமிக்கிறது…", cash: "கையில் பணம்", bank: "வங்கி / UPI", held: "வேறு ஒருவருடையது", yours: "உங்களுடையது", form: "படிவம்" },
  te: { title: "డబ్బు లెక్క", listening: "వింటున్నాను…", speaking: "FLOVA మాట్లాడుతోంది", tap: "మైక్ నొక్కి జవాబు చెప్పండి", type: "టైప్ చేయండి", speak: "మాట్లాడండి", send: "పంపు", later: "తర్వాత", save: "అవును, సేవ్ చేయి", saving: "సేవ్ అవుతోంది…", cash: "చేతిలో క్యాష్", bank: "బ్యాంక్ / UPI", held: "వేరేవాళ్లది", yours: "మీది", form: "ఫారం వాడండి" },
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
  // Read when the mic would open: after "Type instead" the mic never opens on its own.
  const typingRef = useRef(typing);
  typingRef.current = typing;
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
      if (thenListen) setTimeout(() => aliveRef.current && !typingRef.current && listen(), 600);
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
    // Exactly the visible height: the middle scrolls, the controls stay above the gesture bar and keyboard.
    <div className="flova-app h-[calc(100dvh-var(--sat))] overflow-hidden bg-canvas text-ink antialiased">
      <div className="mx-auto h-full w-full max-w-[480px] px-5 pt-3 flex flex-col">
        <header className="shrink-0 flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="w-9 h-9 rounded-xl object-contain" />
          <span className="font-display text-[20px] font-black text-brand-800">{ui.title}</span>
          <div className="ml-auto flex gap-1.5" aria-label={`Question ${at + 1} of ${steps.length}`}>
            {steps.map((s, i) => (
              <span key={s} className={cx("h-1.5 rounded-full transition-all", i <= at ? "w-5 bg-brand-700" : "w-1.5 bg-line")} />
            ))}
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto flex flex-col py-3">
          <div className="my-auto flex flex-col gap-4">
          <p aria-live="polite" className="font-display text-[clamp(21px,6.4vw,26px)] leading-[1.3] font-bold text-ink">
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
          </div>
        </main>

        <TalkFooter
          typing={typing}
          micSupported={speech.supported}
          listening={listening}
          speaking={speaking}
          typed={typed}
          inputLabel={said}
          inputMode={step === "summary" ? "text" : "decimal"}
          labels={{ listening: ui.listening, speaking: ui.speaking, tap: ui.tap, type: ui.type, speak: ui.speak, send: ui.send }}
          onTyped={setTyped}
          onSubmit={() => {
            if (!typed.trim()) return;
            ttsRef.current?.stop();
            speech.reset();
            handleReply(typed);
            setTyped("");
          }}
          onMic={() => {
            if (listening) return speech.stop();
            ttsRef.current?.stop();
            setSpeaking(false);
            listen();
          }}
          onTypeMode={() => {
            typingRef.current = true;
            speech.reset(); // close the mic now and drop anything half-heard
            setTyping(true);
          }}
          onSpeakMode={() => {
            typingRef.current = false;
            setTyping(false);
            ttsRef.current?.stop();
            setSpeaking(false);
            listen();
          }}
          primary={
            step === "summary" ? (
              <button type="button" disabled={saving} onClick={() => void finish(answers)} className="w-full min-h-[54px] rounded-[20px] bg-brand-700 text-white font-display text-[18px] font-bold flex items-center justify-center gap-2 disabled:opacity-60">
                <IconCheck size={20} strokeWidth={3} /> {saving ? ui.saving : ui.save}
              </button>
            ) : null
          }
          links={
            <>
              <Link to="/checkin" replace className="min-h-[44px] inline-flex items-center">
                {ui.form}
              </Link>
              <button type="button" onClick={() => navigate("/app", { replace: true })} className="min-h-[44px]">
                {ui.later}
              </button>
            </>
          }
        />
      </div>
    </div>
  );
}
