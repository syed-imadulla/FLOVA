// Onboarding by voice. First the person picks a language; then FLOVA asks a few short questions out
// loud in that language and listens for spoken answers (typing works too). A reply it does not
// understand gets a simpler question with examples. Nothing is saved until the person says "yes" to the
// summary. Empty spending answers stay unknown (never ₹0).
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PAYOUT_LABELS, VARIABILITY_LABELS, WORK_LABELS } from "../app/profileLabels";
import { useDataVersion } from "../data/DataVersionProvider";
import { formatINR, toPaiseOrNull } from "../lib/money";
import {
  EMPTY_ANSWERS,
  ONB_LANGS,
  isOptionalStep,
  lines,
  localValue,
  nextStep,
  questionFor,
  readAnswer,
  readChangeTarget,
  readLanguage,
  readYesNo,
  retryFor,
  stepsFor,
  stripEcho,
  type OnbAnswers,
  type OnbLang,
  type OnbStep,
} from "../onboarding/voiceOnboarding";
import { useProfile } from "../profile/useProfile";
import { createTtsController } from "../services/tts";
import { PAYOUT_PATTERNS, WORK_PROFILES, type PayoutPattern, type WorkProfile } from "../types/contracts";
import { Splash, cx } from "../ui/kit";
import { IconCheck, IconKeyboard, IconMic } from "../ui/icons";
import { useSpeechToText } from "../voice/useSpeechToText";

const LANG_KEY = "flova.voiceLanguage";

type Phase = "language" | "talk";

/** Short row names for the summary card, in the person's language. */
const ROW: Record<OnbLang, Record<"name" | "work" | "payout" | "variability" | "cod" | "living" | "workCost" | "cushion" | "unknown", string>> = {
  en: { name: "Name", work: "Work", payout: "Paid", variability: "Income", cod: "Cash for others", living: "Home, per day", workCost: "Work, per day", cushion: "Keep safe", unknown: "Not sure" },
  hi: { name: "नाम", work: "काम", payout: "पैसे मिलते हैं", variability: "कमाई", cod: "दूसरों का कैश", living: "घर, रोज़", workCost: "काम, रोज़", cushion: "बचाकर रखना", unknown: "पता नहीं" },
  kn: { name: "ಹೆಸರು", work: "ಕೆಲಸ", payout: "ಹಣ ಸಿಗೋದು", variability: "ಸಂಪಾದನೆ", cod: "ಬೇರೆಯವರ ಕ್ಯಾಶ್", living: "ಮನೆ, ದಿನಕ್ಕೆ", workCost: "ಕೆಲಸ, ದಿನಕ್ಕೆ", cushion: "ಉಳಿಸಿಡೋದು", unknown: "ಗೊತ್ತಿಲ್ಲ" },
  ta: { name: "பெயர்", work: "வேலை", payout: "பணம் கிடைப்பது", variability: "வருமானம்", cod: "மற்றவர் பணம்", living: "வீடு, தினமும்", workCost: "வேலை, தினமும்", cushion: "சேமிப்பு", unknown: "தெரியாது" },
  te: { name: "పేరు", work: "పని", payout: "డబ్బు వచ్చేది", variability: "సంపాదన", cod: "ఇతరుల డబ్బు", living: "ఇల్లు, రోజుకు", workCost: "పని, రోజుకు", cushion: "దాచేది", unknown: "తెలియదు" },
};

const UI: Record<OnbLang, { listening: string; speaking: string; tap: string; type: string; send: string; skip: string; save: string; change: string; saving: string; choose: string }> = {
  en: { listening: "Listening…", speaking: "FLOVA is speaking", tap: "Tap the mic and answer", type: "Type instead", send: "Send", skip: "Skip", save: "Yes, save", change: "Tap a line to change it", saving: "Saving…", choose: "Choose your language" },
  hi: { listening: "सुन रहा हूँ…", speaking: "FLOVA बोल रहा है", tap: "माइक दबाकर जवाब दीजिए", type: "लिखकर बताएं", send: "भेजें", skip: "छोड़ें", save: "हाँ, सेव करें", change: "बदलने के लिए लाइन दबाएं", saving: "सेव हो रहा है…", choose: "Choose your language" },
  kn: { listening: "ಕೇಳ್ತಿದ್ದೀನಿ…", speaking: "FLOVA ಮಾತಾಡ್ತಿದೆ", tap: "ಮೈಕ್ ಒತ್ತಿ ಉತ್ತರಿಸಿ", type: "ಟೈಪ್ ಮಾಡಿ", send: "ಕಳುಹಿಸಿ", skip: "ಬಿಡಿ", save: "ಹೌದು, ಉಳಿಸಿ", change: "ಬದಲಾಯಿಸಲು ಸಾಲು ಒತ್ತಿ", saving: "ಉಳಿಸುತ್ತಿದೆ…", choose: "Choose your language" },
  ta: { listening: "கேட்கிறேன்…", speaking: "FLOVA பேசுகிறது", tap: "மைக்கை அழுத்தி பதில் சொல்லுங்கள்", type: "டைப் செய்யுங்கள்", send: "அனுப்பு", skip: "தவிர்", save: "ஆமாம், சேமி", change: "மாற்ற வரியை அழுத்துங்கள்", saving: "சேமிக்கிறது…", choose: "Choose your language" },
  te: { listening: "వింటున్నాను…", speaking: "FLOVA మాట్లాడుతోంది", tap: "మైక్ నొక్కి జవాబు చెప్పండి", type: "టైప్ చేయండి", send: "పంపు", skip: "వదిలేయి", save: "అవును, సేవ్ చేయి", change: "మార్చడానికి లైన్ నొక్కండి", saving: "సేవ్ అవుతోంది…", choose: "Choose your language" },
};

const YES_NO: Record<OnbLang, [string, string]> = { en: ["Yes", "No"], hi: ["हाँ", "नहीं"], kn: ["ಹೌದು", "ಇಲ್ಲ"], ta: ["ஆமாம்", "இல்லை"], te: ["అవును", "లేదు"] };

/** Tap answers, shown only after a spoken reply was not understood. */
function tapChoices(step: OnbStep, lang: OnbLang): Array<{ label: string; reply: string }> {
  if (step === "work") return WORK_PROFILES.map((w: WorkProfile) => ({ label: `${WORK_LABELS[w].icon} ${WORK_LABELS[w].label}`, reply: w === "other" ? "other" : WORK_LABELS[w].label }));
  if (step === "payout") return PAYOUT_PATTERNS.filter((p: PayoutPattern) => p !== "milestone").map((p) => ({ label: PAYOUT_LABELS[p], reply: p === "per_job" ? "after each job" : p === "variable" ? "different times" : PAYOUT_LABELS[p] }));
  if (step === "variability") return [
    { label: VARIABILITY_LABELS.regular, reply: "same" },
    { label: VARIABILITY_LABELS.variable, reply: "it changes" },
    { label: VARIABILITY_LABELS.seasonal, reply: "season" },
    { label: VARIABILITY_LABELS.unpredictable, reply: "hard to say" },
  ];
  if (step === "cod") return [{ label: YES_NO[lang][0], reply: "yes" }, { label: YES_NO[lang][1], reply: "no" }];
  return [];
}

export function OnboardingScreen() {
  const navigate = useNavigate();
  const { bump } = useDataVersion();
  const { profile, save, loading } = useProfile();
  const speech = useSpeechToText();
  const ttsRef = useRef<ReturnType<typeof createTtsController> | null>(null);
  if (!ttsRef.current) ttsRef.current = createTtsController();

  const [phase, setPhase] = useState<Phase>("language");
  const [lang, setLang] = useState<OnbLang>("en");
  const [step, setStep] = useState<OnbStep>("name");
  const [answers, setAnswers] = useState<OnbAnswers>(EMPTY_ANSWERS);
  const [said, setSaid] = useState<string>(""); // what FLOVA is saying now
  const [heard, setHeard] = useState<string>(""); // the person's last reply
  const [misses, setMisses] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [typing, setTyping] = useState(!speech.supported);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const handledRef = useRef("");
  const aliveRef = useRef(true);

  // "/onboarding?redo=1" (from Profile) answers the questions again by voice; otherwise a finished
  // onboarding goes straight to the app.
  const redo = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("redo") === "1";
  useEffect(() => {
    if (profile?.onboarding_completed && !redo) navigate("/app", { replace: true });
  }, [profile, navigate, redo]);

  // Start from what the profile already holds, so skipping a question never clears an answer.
  const prefilled = useRef(false);
  useEffect(() => {
    if (!profile || prefilled.current) return;
    prefilled.current = true;
    const paise = (v: Parameters<typeof toPaiseOrNull>[0]) => toPaiseOrNull(v);
    setAnswers({
      name: profile.display_name?.trim() || null,
      work: profile.onboarding_completed ? profile.work_profile : null,
      payout: profile.onboarding_completed ? profile.payout_pattern : null,
      variability: profile.onboarding_completed ? profile.income_variability ?? null : null,
      cod: profile.onboarding_completed ? !!profile.handles_cod : null,
      living: paise(profile.daily_living_estimate),
      workCost: paise(profile.daily_work_estimate),
      cushion: paise(profile.safe_runway_buffer),
    });
  }, [profile]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      ttsRef.current?.stop();
      speech.reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const listen = useCallback(
    (l: OnbLang) => {
      if (!speech.supported || !aliveRef.current) return;
      handledRef.current = "";
      speech.start(l, { silenceMs: 1100, maxSeconds: 20, noSpeechMs: 8000, quiet: true });
    },
    [speech]
  );

  /** Say a line, then open the mic for the answer. */
  const say = useCallback(
    async (text: string, l: OnbLang, thenListen = true) => {
      speech.reset();
      setSaid(text);
      setSpeaking(true);
      await ttsRef.current!.speak(text, l);
      if (!aliveRef.current) return;
      setSpeaking(false);
      // The phone's speaker can still be finishing the last word: wait before opening the mic,
      // or FLOVA hears itself.
      if (thenListen) setTimeout(() => aliveRef.current && listen(l), 600);
    },
    [listen, speech]
  );

  function chooseLanguage(l: OnbLang) {
    setLang(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* private mode: the choice still holds for this visit */
    }
    setPhase("talk");
    setStep("name");
    setMisses(0);
    void say(`${lines(l).welcome} ${questionFor("name", l)}`, l);
  }

  async function finish(final: OnbAnswers) {
    if (saving) return;
    setSaving(true);
    setSaveErr(null);
    try {
      await save({
        display_name: final.name,
        work_profile: final.work ?? "other",
        income_variability: final.variability ?? "variable",
        payout_pattern: final.payout ?? "variable",
        handles_cod: !!final.cod,
        daily_living_estimate: final.living,
        daily_work_estimate: final.workCost,
        safe_runway_buffer: final.cushion,
        onboarding_completed: true,
      });
      bump();
      await say(lines(lang).saved, lang, false);
      // First time: count the money by voice straight away, in the same language.
      navigate(redo ? "/app" : "/checkin/voice?first=1", { replace: true });
    } catch (er) {
      setSaveErr(er instanceof Error ? er.message : "Could not save");
      setSaving(false);
    }
  }

  function goTo(next: OnbStep, prefix = "") {
    setStep(next);
    setMisses(0);
    setHeard(""); // a new question starts with no old reply on screen
    const q = questionFor(next, lang);
    void say(prefix ? `${prefix} ${q}` : q, lang);
  }

  function handleReply(text: string) {
    const reply = text.trim();
    if (!reply || saving) return;
    setHeard(reply);

    if (step === "summary") {
      const target = readChangeTarget(reply);
      if (target) return goTo(target);
      const yn = readYesNo(reply);
      if (yn === true) return void finish(answers);
      if (yn === false) return void say(lines(lang).change, lang);
      return void say(lines(lang).confirmRetry, lang);
    }

    const r = readAnswer(step, reply, answers, lang);
    if (r.ok) {
      // "Skip" keeps an answer the profile already had; it never wipes it.
      const merged = { ...r.answers };
      for (const k of Object.keys(merged) as Array<keyof OnbAnswers>) {
        if (merged[k] === null && answers[k] !== null) (merged as Record<string, unknown>)[k] = answers[k];
      }
      setAnswers(merged);
      return goTo(nextStep(step, merged), r.ack);
    }
    const n = misses + 1;
    setMisses(n);
    // Two misses on a question that can be left out: move on rather than loop.
    if (n >= 2 && isOptionalStep(step)) return goTo(nextStep(step, answers));
    void say(retryFor(step, lang), lang);
  }

  // A finished spoken reply.
  useEffect(() => {
    if (speech.status !== "done") return;
    const t = speech.finalText.trim();
    if (!t || handledRef.current === t) return;
    handledRef.current = t;
    if (phase === "language") {
      const l = readLanguage(t);
      if (l) chooseLanguage(l);
      return;
    }
    // Use the whole reply when it already answers; strip echoed question words only when it does not
    // ("after each job" repeats the question's own words and must stay whole).
    const cut = stripEcho(t, said);
    const whole = step === "summary" || readAnswer(step, t, answers, lang).ok;
    handleReply(whole || cut === t ? t : cut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speech.status, speech.finalText]);

  if (loading || (!profile && !saveErr)) return <Splash />;

  const steps = stepsFor(answers);
  const at = Math.max(0, steps.indexOf(step));
  const listening = speech.status === "listening";
  const ui = UI[lang];
  // While listening, show only what is being said now (final words plus live words); never the
  // previous answer.
  const bubble = listening ? `${speech.finalText} ${speech.interim}`.trim() : heard;
  const choices = phase === "talk" && misses > 0 ? tapChoices(step, lang) : [];

  return (
    <div className="flova-app min-h-dvh bg-[#F1E8D6] text-ink antialiased">
      <div className="mx-auto min-h-dvh w-full max-w-[480px] bg-canvas px-5 pt-[calc(env(safe-area-inset-top)+20px)] pb-[calc(env(safe-area-inset-bottom)+20px)] flex flex-col">
        <header className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="w-9 h-9 rounded-xl object-contain" />
          <span className="font-display text-[20px] font-black text-brand-800">FLOVA</span>
          {phase === "talk" ? (
            <div className="ml-auto flex gap-1.5" aria-label={`Question ${at + 1} of ${steps.length}`}>
              {steps.map((s, i) => (
                <span key={s} className={cx("h-1.5 rounded-full transition-all", i <= at ? "w-5 bg-brand-700" : "w-1.5 bg-line")} />
              ))}
            </div>
          ) : null}
        </header>

        {phase === "language" ? (
          <main className="flex-1 flex flex-col justify-center py-8">
            <h1 className="font-display text-[28px] leading-9 font-bold text-ink">{ui.choose}</h1>
            <p className="mt-1 text-[15px] text-ink-muted">FLOVA will talk to you in this language.</p>
            <div className="mt-6 space-y-2.5">
              {ONB_LANGS.map((l) => (
                <button
                  key={l.value}
                  type="button"
                  onClick={() => chooseLanguage(l.value)}
                  className="w-full min-h-[64px] rounded-[20px] bg-white border-[1.5px] border-line px-5 flex items-center justify-between text-left active:scale-[0.99] hover:border-brand-300"
                >
                  <span className="font-display text-[21px] font-bold text-ink">{l.label}</span>
                  <span className="text-[15px] text-ink-muted">{l.hello}</span>
                </button>
              ))}
            </div>
          </main>
        ) : (
          <>
            <main className="flex-1 flex flex-col justify-center py-8 gap-5">
              <p aria-live="polite" className="font-display text-[26px] leading-[34px] font-bold text-ink">
                {said}
              </p>

              {step === "summary" ? (
                <div className="rounded-[22px] bg-white border-[1.5px] border-line divide-y divide-line overflow-hidden">
                  {(
                    [
                      ["name", "name", answers.name ?? "—"],
                      ["work", "work", answers.work ? localValue(lang, "work", answers.work) ?? WORK_LABELS[answers.work].label : "—"],
                      ["payout", "payout", answers.payout ? localValue(lang, "payout", answers.payout) ?? PAYOUT_LABELS[answers.payout] : "—"],
                      ["variability", "variability", answers.variability ? localValue(lang, "variability", answers.variability) ?? VARIABILITY_LABELS[answers.variability] : "—"],
                      ...(steps.includes("cod") ? [["cod", "cod", YES_NO[lang][answers.cod ? 0 : 1]]] : []),
                      ["living", "living", answers.living !== null ? formatINR(answers.living) : ROW[lang].unknown],
                      ["workCost", "workCost", answers.workCost !== null ? formatINR(answers.workCost) : ROW[lang].unknown],
                      ["cushion", "cushion", answers.cushion !== null ? formatINR(answers.cushion) : ROW[lang].unknown],
                    ] as Array<[keyof (typeof ROW)["en"], OnbStep, string]>
                  ).map(([label, target, value]) => (
                    <button key={label} type="button" onClick={() => goTo(target)} className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-canvas">
                      <span className="text-[14px] text-ink-muted">{ROW[lang][label]}</span>
                      <span className="text-[16px] font-semibold text-ink text-right">{value}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {bubble ? (
                <p className="self-end max-w-[85%] rounded-[18px] rounded-br-md bg-brand-50 px-4 py-2.5 text-[17px] text-brand-900">
                  {bubble}
                </p>
              ) : null}

              {choices.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {choices.map((c) => (
                    <button key={c.label} type="button" onClick={() => handleReply(c.reply)} className="min-h-[44px] rounded-full border-[1.5px] border-line bg-white px-4 text-[15px] font-semibold text-ink active:scale-[0.98]">
                      {c.label}
                    </button>
                  ))}
                </div>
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
                    listen(lang);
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
                {isOptionalStep(step) ? (
                  <button type="button" onClick={() => goTo(nextStep(step, answers))} className="min-h-[40px]">
                    {ui.skip}
                  </button>
                ) : null}
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
