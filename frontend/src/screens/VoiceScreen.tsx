// Add by voice — speak or type in your language. Speech becomes text (browser recogniser, or
// Groq Whisper via the process-voice Edge Function), then the AI layer *suggests* a transaction.
// Every result opens a review screen; nothing is saved here.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  appendTurn,
  applyCancelTransition,
  applyClarifyTransition,
  applyConfirmTransition,
  applyCorrectionTransition,
  getAssistantSession,
  resolveConversationalQuery,
  setAssistantSession,
  stagePendingTransaction,
  type AssistantSessionState,
} from "../ai/sessionContext";
import { isFollowUp, recentExchanges } from "../ai/agents/followUp";
import { confirmCandidateTransaction } from "../services/data";
import { toPaise } from "../lib/money";
import { buildVoiceAdvisorGreeting } from "../app/financialAdvisor";
import { paiseToInput, rupeeStringToInput } from "../app/moneyText";
import { useFinancialIntelligence } from "../app/useFinancialIntelligence";
import { useSession } from "../auth/useSession";
import type { ExpenseType, Paise } from "../types/contracts";
import type { QueuedReviewCandidate, ReviewState } from "./AddScreen";
import type { CheckinPrefillState } from "./CheckinScreen";
import type { CommitmentPrefillState } from "./CommitmentsScreen";
import type { PayoutPrefillState } from "./PayoutsScreen";
import { todayLocalISO } from "../data/dates";
import { processVoice, resolveFinancialQuery, type QueryResolutionResult, type VoiceProcessResult } from "../services/voice";
import { createTtsController } from "../services/tts";
import { useAudioRecorder } from "../voice/useAudioRecorder";
import { useSpeechToText } from "../voice/useSpeechToText";
import { detectMoneyMovements, isMoneyRecordStatement } from "../voice/extractTransaction";
import { detectBillSetup, detectPaidRepeatingBill } from "../voice/billSetup";
import { describeMoneyMovements, isQuestionUtterance, movementsNeedPeople, stripMovementSuggestions } from "../voice/moneyMovement";
import { askFlova, prefersAgentAnswer, resolveAnswerLanguage } from "../services/askFlova";
import { isEchoOfAssistant, rememberSpoken, type SpokenLine } from "../voice/echoGuard";
import {
  detectReplyLanguageCommand,
  readReplyLanguage,
  REPLY_LANGUAGES,
  replyLanguageConfirmation,
  saveReplyLanguage,
} from "../voice/replyLanguage";
import {
  FOLLOW_UP_LISTEN,
  conversationEndKind,
  MAX_AUTO_LISTENS,
  readKeepListening,
  saveKeepListening,
  shouldListenAgain,
  shouldListenForReply,
} from "../voice/conversationMode";
import {
  hasNegation,
  isBareYes,
  isConfirmCommand,
  isDiscardCommand,
  mayBypassEchoGuard,
  mentionsAmount,
  normalizeCommandText,
} from "../voice/spokenCommands";
import {
  cancelledLine,
  confirmOrDiscardLine,
  goodbyeLine,
  savedLine,
  type DraftKind,
} from "../voice/voiceMessages";
import { Button, Card, Chip, Notice, Screen, Segmented, cx } from "../ui/kit";
import { MoneyAllocationCard } from "../components/MoneyAllocationCard";
import { IconImage, IconKeyboard, IconMic, IconSparkle, IconStop } from "../ui/icons";

const LANGS = [
  { value: "auto", label: "Auto" },
  { value: "en", label: "English" },
  { value: "hi", label: "हिंदी" },
  { value: "kn", label: "ಕನ್ನಡ" },
  { value: "ta", label: "தமிழ்" },
  { value: "te", label: "తెలుగు" },
  { value: "ml", label: "മലയാളം" },
  { value: "mr", label: "मराठी" },
  { value: "gu", label: "ગુજરાતી" },
  { value: "pa", label: "ਪੰਜਾਬੀ" },
  { value: "hinglish", label: "Hinglish" },
];
const LANG_KEY = "flova.voiceLanguage";

const EXAMPLES: Record<string, string[]> = {
  en: ["Earned 850 today", "Spent 150 on food", "Petrol 300 for work", "Received platform payout of 2,000"],
  hi: ["आज 850 कमाए", "खाने पर 150 खर्च किए", "पेट्रोल 300 डाला"],
  kn: ["ಇವತ್ತು 850 ಗಳಿಸಿದೆ", "ಊಟಕ್ಕೆ 150 ಖರ್ಚು", "ಪೆಟ್ರೋಲ್ 300 ಹಾಕಿಸಿದೆ"],
  ta: ["இன்று 850 சம்பாதித்தேன்", "சாப்பாடு 150 செலவு", "பெட்ரோல் 300 போட்டேன்"],
  te: ["ఈరోజు 850 వచ్చింది", "భోజనం 150 ఖర్చు", "పెట్రోల్ 300 పోశాను"],
  ur: ["آج 850 کمائے", "کھانے پر 150 خرچ کیے"],
};

function readLang(): string {
  try {
    return localStorage.getItem(LANG_KEY) || "auto";
  } catch {
    return "auto";
  }
}

const SUGGESTED_PROMPTS = [
  "How did my day go?",
  "How much did I earn today?",
  "Where did my money go this week?",
  "How can I save for upcoming bills?",
];

const DAY_SILENCE_MS = 4000;
const DAY_MAX_SECONDS = 90;

export function VoiceScreen() {
  const navigate = useNavigate();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [searchParams] = useSearchParams();
  const autoRecordGuardRef = useRef<boolean>(false);
  const listeningRef = useRef<boolean>(false);
  const requestSeqRef = useRef(0);
  const speech = useSpeechToText();
  const recorder = useAudioRecorder();
  const { data: intel, rawInput, transactions: recentTx } = useFinancialIntelligence({ horizonDays: 7 });
  const runway = intel?.runway ?? null;
  const [mode, setMode] = useState<"voice" | "type">("voice");
  const [lang, setLang] = useState<string>(readLang);
  const [sessionState, setSessionState] = useState<AssistantSessionState>(() => getAssistantSession(userId, readLang()));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ q: string; r: QueryResolutionResult } | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [speakingWhat, setSpeakingWhat] = useState<"greeting" | "answer" | "other" | null>(null);
  const [unclear, setUnclear] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [movementNotice, setMovementNotice] = useState<{ text: string; people: boolean } | null>(null);
  const [billOffer, setBillOffer] = useState<CommitmentPrefillState | null>(null);
  const [dayMode, setDayMode] = useState(false);
  const [aiOffline, setAiOffline] = useState(false);
  const [replyLang, setReplyLang] = useState<string | null>(readReplyLanguage);
  const [keepListening, setKeepListening] = useState<boolean>(readKeepListening);
  const autoListensRef = useRef(0);
  const lastSpeechEndedAtRef = useRef(0);
  const listenStartedAtRef = useRef(0);
  const handledBlob = useRef<Blob | null>(null);
  const handledSpeech = useRef<string>("");
  const greetedRef = useRef(false);
  // What FLOVA said recently, so the mic never acts on FLOVA's own voice.
  const spokenRef = useRef<SpokenLine[]>([]);
  const ttsRef = useRef<ReturnType<typeof createTtsController> | null>(null);
  if (!ttsRef.current) ttsRef.current = createTtsController();
  const advisorGreeting = buildVoiceAdvisorGreeting(intel?.advisorBriefing ?? null);

  // Sync ephemeral session with user identity & cancel TTS on unmount / background
  useEffect(() => {
    setSessionState(getAssistantSession(userId, lang));
  }, [userId, lang]);

  useEffect(() => {
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        ttsRef.current?.stop();
        setSpeaking(false);
        setSpeakingWhat(null);
        speech.reset();
        recorder.resetRecording();
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      ttsRef.current?.cleanup();
    };
  }, []);

  // Prefer the browser recogniser (live transcript, many Indian languages); fall back to
  // recording audio for Groq Whisper on browsers without it.
  const useBrowserSpeech = speech.supported;

  // Auto-record one-shot execution guard
  useEffect(() => {
    const isDay = searchParams.get("day") === "true";
    const shouldAutoRecord = isDay || searchParams.get("autoRecord") === "true";
    if (shouldAutoRecord && !autoRecordGuardRef.current) {
      autoRecordGuardRef.current = true;
      // Strip autoRecord from URL immediately to prevent remount duplicate triggers
      navigate("/voice", { replace: true });

      if (isDay) {
        startDayStory();
        return;
      }

      // Start recording once, never while FLOVA is talking
      ttsRef.current?.stop();
      setSpeaking(false);
      setSpeakingWhat(null);
      if (useBrowserSpeech) {
        if (speech.status === "idle") speech.start(lang);
      } else {
        if (recorder.status === "idle") void recorder.startRecording();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, navigate, useBrowserSpeech, lang, speech, recorder]);

  function chooseLang(v: string) {
    setLang(v);
    try {
      localStorage.setItem(LANG_KEY, v);
    } catch {
      /* per-device convenience only */
    }
  }

  // Speak the contextual advisor greeting once when VoiceScreen opens (never auto-starts mic)
  useEffect(() => {
    if (greetedRef.current || !advisorGreeting) return;
    // The mic tab starts listening at once; speaking the greeting then would let the mic hear FLOVA.
    if (searchParams.get("autoRecord") === "true" || searchParams.get("day") === "true" || autoRecordGuardRef.current || listeningRef.current) {
      greetedRef.current = true;
      return;
    }
    greetedRef.current = true;
    const live = getAssistantSession(userId, lang);
    const lastAssistant = [...live.turns].reverse().find((t) => t.role === "assistant");
    if (lastAssistant?.text !== advisorGreeting) {
      updateSession(
        appendTurn(live, { role: "assistant", text: advisorGreeting, intent: "financial_query", queryType: "advisor_briefing" })
      );
    }
    void (async () => {
      const played = await speakText(advisorGreeting, undefined, "greeting");
      if (!played || listeningRef.current) return;
      if (
        !shouldListenForReply({
          spoken: true,
          keepListening,
          played,
          voiceMode: mode === "voice",
          browserSpeech: useBrowserSpeech,
          visible: typeof document === "undefined" || document.visibilityState === "visible",
          autoListens: autoListensRef.current,
        })
      ) {
        return;
      }
      autoListensRef.current += 1;
      handledSpeech.current = "";
      speech.start(lang, { ...FOLLOW_UP_LISTEN, quiet: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisorGreeting]);

  // Browser speech finished → understand the transcript.
  useEffect(() => {
    if (speech.status === "done" && speech.finalText && handledSpeech.current !== speech.finalText) {
      handledSpeech.current = speech.finalText;
      setDayMode(false);
      void run({ text: speech.finalText, spoken: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speech.status, speech.finalText]);

  // Audio recording finished (Whisper path) → transcribe + understand.
  useEffect(() => {
    if (recorder.status === "stopped" && recorder.audioBlob && handledBlob.current !== recorder.audioBlob) {
      handledBlob.current = recorder.audioBlob;
      setDayMode(false);
      void run({ blob: recorder.audioBlob, spoken: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder.status, recorder.audioBlob]);

  function updateSession(next: AssistantSessionState) {
    setAssistantSession(next);
    setSessionState(next);
  }

  function messageLang(said: string): string {
    return resolveAnswerLanguage(lang, said, replyLang);
  }

  function draftSummary(draft: { type: string; amount: string }): { kind: DraftKind; amount: Paise } {
    let amount: Paise = 0;
    try {
      amount = toPaise(draft.amount.trim() === "" ? "" : draft.amount);
    } catch {
      amount = 0; // an odd amount never breaks the voice flow; the card still shows what was heard
    }
    return { kind: draft.type === "income" ? "income" : "expense", amount };
  }

  function speakAuto(txt: string, shouldSpeak: boolean, language?: string) {
    if (!shouldSpeak || !txt.trim()) return;
    void speakText(txt, language);
  }

  async function speakAndListen(txt: string, spoken: boolean, language?: string) {
    if (!spoken || !txt.trim()) return;
    const played = await speakText(txt, language);
    if (
      !shouldListenForReply({
        spoken,
        keepListening,
        played,
        voiceMode: mode === "voice",
        browserSpeech: useBrowserSpeech,
        visible: typeof document === "undefined" || document.visibilityState === "visible",
        autoListens: autoListensRef.current,
      })
    ) {
      return;
    }
    if (listeningRef.current) return;
    autoListensRef.current += 1;
    handledSpeech.current = "";
    speech.start(lang, { ...FOLLOW_UP_LISTEN, quiet: true });
  }

  async function speakAnswer(txt: string, spoken: boolean, language?: string) {
    if (!spoken || !txt.trim()) return;
    const played = await speakText(txt, language);
    const live = getAssistantSession(userId, lang);
    const go = shouldListenAgain({
      spoken,
      keepListening,
      played,
      hasPendingAction: Boolean(live.pending_action),
      voiceMode: mode === "voice",
      browserSpeech: useBrowserSpeech,
      visible: typeof document === "undefined" || document.visibilityState === "visible",
      autoListens: autoListensRef.current,
    });
    if (!go || listeningRef.current) return;
    autoListensRef.current += 1;
    handledSpeech.current = "";
    speech.start(lang, { ...FOLLOW_UP_LISTEN, quiet: true });
  }

  function openBillForm(rawText: string, spoken: boolean): boolean {
    const bill = detectBillSetup(rawText, todayLocalISO());
    if (!bill) return false;
    const state: CommitmentPrefillState = {
      aiNote: `FLOVA heard: “${rawText}”. Check the bill and tap Save. Nothing is saved yet.`,
      prefill: {
        title: bill.title,
        amount: bill.amountRupees ?? undefined,
        dueDate: bill.dueDate ?? undefined,
        repeat: bill.repeat,
        kind: bill.kind,
      },
    };
    speakAuto("Check the bill details and tap Save.", spoken);
    navigate("/commitments", { state });
    return true;
  }

  // Phase A: any money question goes to the read-only agents. Returns false if a newer request took over.
  // `fixed` is the old deterministic answer, used when the AI is unavailable (it is more detailed
  // than the agents' offline sentence).
  async function answerWithAgents(
    question: string,
    spoken: boolean,
    seq: number,
    fixed?: QueryResolutionResult | null,
    replyOverride?: string | null
  ): Promise<boolean> {
    const res = await askFlova({
      question,
      language: lang,
      ctx: {
        snapshot: intel,
        runwayInput: rawInput,
        transactions: recentTx,
        todayISO: intel?.todayISO ?? todayLocalISO(),
      },
      history: recentExchanges(getAssistantSession(userId, lang).turns, Date.now()),
      replyLanguage: replyOverride !== undefined ? replyOverride : replyLang,
    });
    if (seq !== requestSeqRef.current) return false;
    const useFixed = res.source === "offline" && fixed ? fixed : null;
    const r: QueryResolutionResult = useFixed ?? {
      queryType: "ask_flova",
      answer: res.answer,
      details: [],
      status: res.source === "ai" || res.missing.length === 0 ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
    };
    let nextSess = appendTurn(
      { ...getAssistantSession(userId, lang), pendingClarification: null },
      { role: "user", text: question, intent: "financial_query", queryType: "ask_flova" }
    );
    nextSess = appendTurn(nextSess, { role: "assistant", text: r.answer, intent: "financial_query", queryType: r.queryType });
    updateSession(nextSess);
    setAnswer({ q: question, r });
    void speakAnswer(r.answer, spoken, useFixed ? "en" : res.language);
    return true;
  }

  async function run(input: { blob?: Blob; text?: string; spoken?: boolean }) {
    const seq = ++requestSeqRef.current;
    const currentSession = getAssistantSession(userId, lang);
    const trimmedText = input.text?.trim() ?? "";
    const commandText = normalizeCommandText(trimmedText);

    setBusy(true);
    setError(null);
    setAnswer(null);
    setUnclear(null);
    setStatusNotice(null);
    setMovementNotice(null);
    setBillOffer(null);

    try {
      let workingSession = currentSession;

      // Echo guard: the mic heard FLOVA's own voice. Never act on it.
      if (
        input.spoken &&
        trimmedText &&
        isEchoOfAssistant(trimmedText, spokenRef.current) &&
        !mayBypassEchoGuard({
          normalised: commandText,
          listenStartedAt: listenStartedAtRef.current,
          lastSpeechEndedAt: lastSpeechEndedAtRef.current,
        })
      ) {
        setStatusNotice("That sounded like FLOVA's own voice, so nothing was done. Please speak again.");
        return;
      }

      // Goodbye: "thank you", "धन्यवाद", "bye", "stop", or a plain "ठीक है" / "ok" after an answer.
      // A plain "ok" right after the greeting's offer means yes, so it is handled later as a yes.
      if (trimmedText && !workingSession.pending_action) {
        const endKind = conversationEndKind(commandText);
        const lastAssistant = [...workingSession.turns].reverse().find((t) => t.role === "assistant");
        const offerOpen = lastAssistant?.queryType === "advisor_briefing";
        if (endKind && !(endKind === "ok" && offerOpen)) {
          autoListensRef.current = MAX_AUTO_LISTENS; // no more auto-listening until the next tap
          if (listeningRef.current) speech.stop();
          const line = goodbyeLine(messageLang(trimmedText), endKind);
          updateSession(appendTurn(workingSession, { role: "user", text: trimmedText, intent: "conversation_end" }));
          setStatusNotice(line);
          speakAuto(line, Boolean(input.spoken), messageLang(trimmedText));
          return;
        }
      }

      // 0. Reply language by voice ("reply in Kannada"). Changes only the reply language, never the input chip.
      if (trimmedText) {
        const cmd = detectReplyLanguageCommand(commandText);
        if (cmd) {
          const code = cmd.kind === "set" ? cmd.code : null;
          saveReplyLanguage(code);
          setReplyLang(code);
          const msg = replyLanguageConfirmation(code);
          if (cmd.remaining.split(/\s+/).filter(Boolean).length < 2) {
            if (workingSession.pending_action) {
              const { kind, amount } = draftSummary(workingSession.pending_action.draft);
              const line = `${msg} ${confirmOrDiscardLine(code ?? messageLang(trimmedText), kind, amount)}`;
              setStatusNotice(line);
              void speakAndListen(line, Boolean(input.spoken), code ?? "en");
              return;
            }
            setStatusNotice(msg);
            void speakAndListen(msg, Boolean(input.spoken), code ?? "en");
            return;
          }
          // "Tell me in Kannada how much I earned today": answer the rest straight away using original words.
          const origCmd = detectReplyLanguageCommand(trimmedText);
          const restQuestion = origCmd ? origCmd.remaining : trimmedText;
          setStatusNotice(msg);
          await answerWithAgents(restQuestion, Boolean(input.spoken), seq, undefined, code);
          return;
        }
      }

      // 1. Pending action transitions (cancel, clarify, confirm, correct)
      if (trimmedText && workingSession.pending_action) {
        const discard = isDiscardCommand(commandText);
        const cancelRes = discard
          ? applyCancelTransition(workingSession)
          : applyCancelTransition(workingSession, commandText);
        if (cancelRes.cancelled) {
          updateSession(appendTurn(cancelRes.state, { role: "user", text: trimmedText, intent: "cancel" }));
          const l = messageLang(trimmedText);
          const msg = cancelledLine(l);
          setStatusNotice(msg);
          void speakAndListen(msg, Boolean(input.spoken), l);
          return;
        }

        if (workingSession.confirmation_status === "clarifying") {
          const clar = applyClarifyTransition(workingSession, trimmedText);
          if (clar.status === "resolved") {
            const updated = appendTurn(clar.state, { role: "user", text: trimmedText, intent: "clarification" });
            updateSession(updated);
            const waitingDraft = clar.state.pending_action?.draft ?? workingSession.pending_action.draft;
            const { kind, amount } = draftSummary(waitingDraft);
            const l = messageLang(trimmedText);
            const msg = confirmOrDiscardLine(l, kind, amount);
            setStatusNotice(msg);
            void speakAndListen(msg, Boolean(input.spoken), l);
            return;
          }
          if (clar.status === "still_missing") {
            const updated = appendTurn(clar.state, { role: "user", text: trimmedText, intent: "clarification" });
            updateSession(updated);
            const prompt = clar.state.pending_action?.prompt ?? "Please share the missing details.";
            setUnclear(prompt);
            void speakAndListen(prompt, Boolean(input.spoken));
            return;
          }
          // new_intent: replace stale clarification
          workingSession = { ...workingSession, pendingClarification: null, pending_action: null, missing_fields: [], confirmation_status: "idle" };
          updateSession(workingSession);
        } else if (workingSession.confirmation_status === "awaiting_confirmation") {
          // A "no" in any script never confirms ("मत सेव करो" = don't save).
          const confRes = await applyConfirmTransition(workingSession, isConfirmCommand(commandText) ? commandText : "no", confirmCandidateTransaction);
          if (confRes.status === "confirmed") {
            const { kind, amount } = draftSummary(workingSession.pending_action.draft);
            updateSession(appendTurn(confRes.state, { role: "user", text: trimmedText, intent: "confirm" }));
            const l = messageLang(trimmedText);
            const msg = savedLine(l, kind, amount);
            setStatusNotice(msg);
            void speakAndListen(msg, Boolean(input.spoken), l);
            return;
          }
          if (confRes.status === "rejected_duplicate" || confRes.status === "persist_failed") {
            setError(confRes.error || "Could not save transaction.");
            return;
          }

          const corrRes = applyCorrectionTransition(workingSession, trimmedText);
          if (corrRes.updatedFields.length > 0) {
            updateSession(appendTurn(corrRes.state, { role: "user", text: trimmedText, intent: "correct" }));
            const updatedDraft = corrRes.state.pending_action?.draft ?? workingSession.pending_action.draft;
            const { kind, amount } = draftSummary(updatedDraft);
            const l = messageLang(trimmedText);
            const msg = confirmOrDiscardLine(l, kind, amount);
            setStatusNotice(msg);
            void speakAndListen(msg, Boolean(input.spoken), l);
            return;
          }
          if (confRes.status === "rejected_ambiguous" && !/\b(spent|earned|paid|received|bought|what|how|show|tell)\b/i.test(trimmedText)) {
            const { kind, amount } = draftSummary(workingSession.pending_action.draft);
            const l = messageLang(trimmedText);
            const msg = confirmOrDiscardLine(l, kind, amount);
            setUnclear(msg);
            void speakAndListen(msg, Boolean(input.spoken), l);
            return;
          }
        }
      }

      const lastAssistantTurn = [...workingSession.turns].reverse().find((t) => t.role === "assistant");
      const queryText =
        !workingSession.pending_action &&
        lastAssistantTurn?.queryType === "advisor_briefing" &&
        isBareYes(commandText)
          ? "yes, explain"
          : trimmedText;

      if (trimmedText && !input.blob && openBillForm(trimmedText, Boolean(input.spoken))) return;

      // 2. Try deterministic Phase 6A financial tool / follow-up query resolution first for text queries
      if (trimmedText && !input.blob) {
        const convAnswer = resolveConversationalQuery({
          text: queryText,
          turns: workingSession.turns,
          userId,
          snapshot: intel,
          runwayInput: rawInput,
          processedRunway: runway,
        });
        // "Earned 850 today" or "Paid rent 3000" records money; it is not a question, whatever
        // topic (earnings, bills, savings) the question matcher thought it was about.
        const isRecordNotQuestion = isMoneyRecordStatement(trimmedText);
        if (convAnswer && !isRecordNotQuestion && prefersAgentAnswer(convAnswer.queryType)) {
          // Phase B: plain words in the user's language; the fixed answer stays as the offline backup.
          await answerWithAgents(trimmedText, Boolean(input.spoken), seq, convAnswer);
          return;
        }
        if (convAnswer && !isRecordNotQuestion) {
          let nextSess = appendTurn({ ...workingSession, pendingClarification: null, last_tool_result: convAnswer }, { role: "user", text: trimmedText, intent: "financial_query", queryType: convAnswer.queryType });
          nextSess = appendTurn(nextSess, { role: "assistant", text: convAnswer.answer, intent: "financial_query", queryType: convAnswer.queryType });
          updateSession(nextSess);
          setAnswer({ q: trimmedText, r: convAnswer });
          void speakAnswer(convAnswer.answer, Boolean(input.spoken));
          return;
        }
        // Any other money question: ask the agents (never for statements that record money).
        if (isQuestionUtterance(trimmedText) && !isMoneyRecordStatement(trimmedText)) {
          await answerWithAgents(trimmedText, Boolean(input.spoken), seq);
          return;
        }
      }

      if (trimmedText && !input.blob && isFollowUp(trimmedText) && recentExchanges(workingSession.turns, Date.now()).length > 0) {
        await answerWithAgents(trimmedText, Boolean(input.spoken), seq);
        return;
      }

      const res: VoiceProcessResult = await processVoice({
        audioBlob: input.blob,
        mimeType: recorder.mimeType || undefined,
        text: input.text,
        language: lang === "auto" ? undefined : lang,
        conversationId: workingSession.conversation_id,
        pendingAction: workingSession.pending_action
          ? {
              candidateId: workingSession.pending_action.candidateId,
              type: workingSession.pending_action.draft.type,
              amount: workingSession.pending_action.draft.amount,
              category: workingSession.pending_action.draft.category,
              expenseType: workingSession.pending_action.draft.expenseType,
            }
          : undefined,
      });
      if (seq !== requestSeqRef.current) return; // Ignore stale async response

      const offline = res.source !== "edge_function";
      setAiOffline(offline);
      if (input.blob && offline) {
        setError("The FLOVA voice AI service isn't reachable, so this recording couldn't be transcribed. Type it instead, or try again later.");
        return;
      }
      await routeResult(res, input.text ?? "", offline, Boolean(input.spoken));
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      if (seq === requestSeqRef.current) {
        setBusy(false);
        recorder.resetRecording();
      }
    }
  }

  async function routeResult(res: VoiceProcessResult, typed: string, offline: boolean, spoken = false) {
    const seq = requestSeqRef.current;
    const said = (res.transcript || typed).trim();
    const commandSaid = normalizeCommandText(said);
    if (
      spoken &&
      said &&
      isEchoOfAssistant(said, spokenRef.current) &&
      !mayBypassEchoGuard({
        normalised: commandSaid,
        listenStartedAt: listenStartedAtRef.current,
        lastSpeechEndedAt: lastSpeechEndedAtRef.current,
      })
    ) {
      setStatusNotice("That sounded like FLOVA's own voice, so nothing was done. Please speak again.");
      return;
    }
    const dto = res.extraction;
    const intent = dto.entry_intent;
    const how = offline ? "Understood with basic on-device matching. Please check each field." : "Understood by FLOVA AI. Check the details below.";
    const aiNote = said ? `FLOVA heard: “${said}”. ${how}` : how;

    // Handle pending-action turns returned from audio (Groq Whisper -> process-voice) path
    const liveSession = getAssistantSession(userId, lang);
    if (liveSession.pending_action && (said || res.turn_action)) {
      const actionIntent = res.turn_action?.action_intent;
      const discard = isDiscardCommand(commandSaid);
      const cancelRes =
        actionIntent === "cancel" || discard
          ? applyCancelTransition(liveSession)
          : applyCancelTransition(liveSession, commandSaid);
      if (cancelRes.cancelled) {
        updateSession(appendTurn(cancelRes.state, { role: "user", text: said, intent: "cancel" }));
        const l = messageLang(said);
        const msg = cancelledLine(l);
        setStatusNotice(msg);
        void speakAndListen(msg, spoken, l);
        return;
      }

      if (liveSession.confirmation_status === "clarifying" && said) {
        const clar = applyClarifyTransition(liveSession, said);
        if (clar.status === "resolved") {
          updateSession(appendTurn(clar.state, { role: "user", text: said, intent: "clarification" }));
          const waitingDraft = clar.state.pending_action?.draft ?? liveSession.pending_action.draft;
          const { kind, amount } = draftSummary(waitingDraft);
          const l = messageLang(said);
          const msg = confirmOrDiscardLine(l, kind, amount);
          setStatusNotice(msg);
          void speakAndListen(msg, spoken, l);
          return;
        }
        if (clar.status === "still_missing") {
          updateSession(appendTurn(clar.state, { role: "user", text: said, intent: "clarification" }));
          const prompt = clar.state.pending_action?.prompt ?? "Please share the missing details.";
          setUnclear(prompt);
          void speakAndListen(prompt, spoken);
          return;
        }
      } else if (liveSession.confirmation_status === "awaiting_confirmation") {
        const confirmUtterance =
          hasNegation(commandSaid) || mentionsAmount(said)
            ? "no" // a "no" or amount in any script never confirms
            : actionIntent === "confirm" && res.turn_action?.explicit_confirmation && said.split(/\s+/).filter(Boolean).length <= 6
              ? "Yes, save it."
              : isConfirmCommand(commandSaid)
                ? commandSaid
                : "no";
        const confRes = await applyConfirmTransition(
          liveSession,
          confirmUtterance,
          confirmCandidateTransaction
        );
        if (confRes.status === "confirmed") {
          const { kind, amount } = draftSummary(liveSession.pending_action.draft);
          updateSession(appendTurn(confRes.state, { role: "user", text: said, intent: "confirm" }));
          const l = messageLang(said);
          const msg = savedLine(l, kind, amount);
          setStatusNotice(msg);
          void speakAndListen(msg, spoken, l);
          return;
        }
        if (confRes.status === "rejected_duplicate" || confRes.status === "persist_failed") {
          setError(confRes.error || "Could not save transaction.");
          return;
        }

        const corrRes = applyCorrectionTransition(liveSession, said);
        if (corrRes.updatedFields.length > 0) {
          updateSession(appendTurn(corrRes.state, { role: "user", text: said, intent: "correct" }));
          const updatedDraft = corrRes.state.pending_action?.draft ?? liveSession.pending_action.draft;
          const { kind, amount } = draftSummary(updatedDraft);
          const l = messageLang(said);
          const msg = confirmOrDiscardLine(l, kind, amount);
          setStatusNotice(msg);
          void speakAndListen(msg, spoken, l);
          return;
        }
        if (confRes.status === "rejected_ambiguous" && intent !== "financial_query" && intent !== "query") {
          const { kind, amount } = draftSummary(liveSession.pending_action.draft);
          const l = messageLang(said);
          const msg = confirmOrDiscardLine(l, kind, amount);
          setUnclear(msg);
          void speakAndListen(msg, spoken, l);
          return;
        }
      }
    }

    if (said && (intent === "transaction" || intent === "unknown") && openBillForm(said, spoken)) return;

    // V0 guard: lending, borrowing, repayments and own-account transfers are never income or
    // spending. Applies to both the AI and the on-device result, whatever type they suggested.
    let candidates = res.candidates && res.candidates.length > 0 ? res.candidates : res.candidate ? [res.candidate] : [];
    let txList = Array.isArray(dto.transactions) && dto.transactions.length > 0 ? dto.transactions : dto.transaction ? [dto.transaction] : [];
    let movementNote = "";
    if (intent === "transaction" || intent === "unknown") {
      const movements = detectMoneyMovements(said);
      if (movements.length > 0) {
        const kept = stripMovementSuggestions(candidates, txList, movements);
        candidates = kept.candidates;
        txList = kept.transactions;
        movementNote = describeMoneyMovements(movements);
        setMovementNotice({ text: movementNote, people: movementsNeedPeople(movements) });
        if (candidates.length === 0 && txList.length === 0) {
          speakAuto(movementNote, spoken);
          return;
        }
      }
    }

    if (intent === "transaction") {

      if (candidates.length > 1) {
        // Multi-transaction utterance: Queue distinct transactions for batch & sequential review on /add
        const first = candidates[0];
        const firstTx = txList[0];
        const firstType = first.type ?? firstTx?.type ?? "expense";

        const remainingCandidates: QueuedReviewCandidate[] = candidates.slice(1).map((cand, idx) => {
          const tx = txList[idx + 1];
          const tType = cand.type ?? tx?.type ?? "expense";
          return {
            candidateId: cand.id || cand.candidate_id || `cand-${Date.now()}-${idx + 1}`,
            draft: {
              type: tType,
              amount: paiseToInput(cand.amountPaise ?? cand.amount_paise ?? null) || rupeeStringToInput(tx?.amount),
              category: cand.category || tx?.category || (tType === "income" ? "earnings" : "other"),
              expenseType: (cand.expenseType ?? cand.expense_type ?? tx?.expense_type ?? "") || "",
              ownership: cand.ownership ?? tx?.ownership ?? "mine",
              date: cand.date || tx?.date || todayLocalISO(),
              note: tx?.description || cand.description || "",
            },
            transcript: said,
            aiNote: `FLOVA extracted multiple transactions from: “${said}”. Reviewing entry ${idx + 2} of ${candidates.length}.`,
          };
        });

        const state: ReviewState = {
          origin: "voice",
          candidateId: first.id || first.candidate_id,
          transcript: said,
          aiNote: `${movementNote ? `${movementNote} ` : ""}FLOVA extracted ${candidates.length} transactions from: “${said}”. Review candidates together or one by one.`,
          batchCandidates: candidates,
          remainingCandidates,
          queueIndex: 1,
          queueTotal: candidates.length,
          draft: {
            type: firstType,
            amount: paiseToInput(first.amountPaise ?? first.amount_paise ?? null) || rupeeStringToInput(firstTx?.amount),
            category: first.category || firstTx?.category || (firstType === "income" ? "earnings" : "other"),
            expenseType: (first.expenseType ?? first.expense_type ?? firstTx?.expense_type ?? "") || "",
            ownership: first.ownership ?? firstTx?.ownership ?? "mine",
            date: first.date || firstTx?.date || todayLocalISO(),
            note: firstTx?.description || first.description || "",
          },
        };
        navigate("/add", { state });
        return;
      }

      const paidBill = said ? detectPaidRepeatingBill(said, todayLocalISO()) : null;
      if (paidBill) {
        setBillOffer({
          aiNote: `FLOVA heard: “${said}”. This sets up the next ${paidBill.title.toLowerCase()}, not the one you just paid. Check it and tap Save. Nothing is saved yet.`,
          prefill: {
            title: paidBill.title,
            amount: paidBill.amountRupees ?? undefined,
            dueDate: paidBill.dueDate ?? undefined,
            repeat: paidBill.repeat,
            kind: paidBill.kind,
          },
        });
      }

      const c = candidates[0] ?? null;
      const tx = txList[0] ?? null;
      const type = c?.type ?? tx?.type ?? "expense";
      const draft = {
        type,
        amount: c ? paiseToInput(c.amountPaise ?? c.amount_paise ?? null) : rupeeStringToInput(tx?.amount),
        category: c?.category || tx?.category || (type === "income" ? "earnings" : ""),
        expenseType: ((c?.expenseType ?? c?.expense_type ?? tx?.expense_type ?? "") || "") as ExpenseType | "",
        ownership: c?.ownership ?? tx?.ownership ?? "mine",
        date: c?.date || tx?.date || todayLocalISO(),
        note: tx?.description || "",
      };

      const missing: Array<"amount" | "expenseType"> = [];
      if (!draft.amount) missing.push("amount");
      if (type === "expense" && draft.ownership === "mine" && !draft.expenseType) missing.push("expenseType");

      const candId = c?.id || c?.candidate_id || `cand-${Date.now()}`;
      const staged = stagePendingTransaction(getAssistantSession(userId, lang), candId, draft);
      updateSession(appendTurn(staged, { role: "user", text: said, intent: "transaction" }));
      if (staged.confirmation_status === "clarifying") {
        const prompt = staged.pending_action?.prompt ?? "Please provide the missing details.";
        setUnclear(prompt);
        void speakAndListen(`${movementNote} ${prompt}`.trim(), spoken);
      } else {
        const { kind, amount } = draftSummary(draft);
        const l = messageLang(said);
        setStatusNotice(aiNote);
        void speakAndListen(`${movementNote} ${confirmOrDiscardLine(l, kind, amount)}`.trim(), spoken, l);
      }
      return;
    }
    if (intent === "expected_payout" && dto.expected_payout) {
      const ep = dto.expected_payout;
      const state: PayoutPrefillState = {
        aiNote,
        prefill: { amount: rupeeStringToInput(ep.expected_amount), source: ep.source || "", date: ep.expected_date || "", kind: ep.kind || undefined },
      };
      navigate("/payouts", { state });
      return;
    }
    if (intent === "balance_checkin" && dto.balance_checkin) {
      const bc = dto.balance_checkin;
      const state: CheckinPrefillState = {
        aiNote,
        prefill: { cash: rupeeStringToInput(bc.cash_amount), bank: rupeeStringToInput(bc.bank_amount), held: rupeeStringToInput(bc.not_mine_amount) },
      };
      navigate("/checkin", { state });
      return;
    }
    if ((intent === "financial_query" || intent === "query") && (dto.financial_query || dto.query)) {
      const fq = (dto.financial_query || dto.query)!;
      const unified = said
        ? resolveConversationalQuery({
            text: said,
            turns: liveSession.turns,
            userId,
            snapshot: intel,
            runwayInput: rawInput,
            processedRunway: runway,
            queryTypeHint: fq.query_type,
            scenarioParams: fq.scenario_params,
          })
        : null;
      const deterministic = unified ? null : resolveFinancialQuery(fq, rawInput, runway, intel, userId);
      const fixed = unified ?? deterministic;
      // Phase B: every money question goes to the agents, except allocation and advisor follow-ups.
      if (said && (!fixed || prefersAgentAnswer(fixed.queryType))) {
        await answerWithAgents(said, spoken, seq, fixed && fixed.status === "CONFIRMED" ? fixed : null);
        return;
      }
      const resolved = (unified ?? deterministic)!;
      let nextSess = appendTurn({ ...getAssistantSession(userId, lang), pendingClarification: null }, { role: "user", text: said, intent: "financial_query", queryType: resolved.queryType });
      nextSess = appendTurn(nextSess, { role: "assistant", text: resolved.answer, intent: "financial_query", queryType: resolved.queryType });
      updateSession(nextSess);
      setAnswer({ q: said, r: resolved });
      void speakAnswer(resolved.answer, spoken);
      return;
    }
    if (said && !isMoneyRecordStatement(said) && isFollowUp(said) && recentExchanges(getAssistantSession(userId, lang).turns, Date.now()).length > 0) {
      await answerWithAgents(said, spoken, seq);
      return;
    }
    // Not a record and not a known question type: let the agents try to answer it.
    if (said && !isMoneyRecordStatement(said)) {
      await answerWithAgents(said, spoken, seq);
      return;
    }
    const fallbackPrompt =
      dto.metadata?.clarification_questions?.[0] ||
        (said
          ? `FLOVA couldn't find an amount or transaction in “${said}”. Say the amount and what it was for${offline ? ", or type it" : ""}.`
          : "FLOVA couldn't hear that clearly. Please try again.");
    setUnclear(fallbackPrompt);
    speakAuto(fallbackPrompt, spoken);
  }

  const listening = useBrowserSpeech ? speech.status === "listening" : recorder.status === "recording" || recorder.status === "requesting_permission";
  listeningRef.current = listening;
  useEffect(() => {
    if (listening) listenStartedAtRef.current = Date.now();
  }, [listening]);
  const secs = useBrowserSpeech ? speech.seconds : recorder.durationSeconds;
  const canRecord = useBrowserSpeech || recorder.isSupported;
  const liveText = useBrowserSpeech ? `${speech.finalText} ${speech.interim}`.trim() : "";
  const micError = useBrowserSpeech ? (speech.status === "error" ? speech.error : null) : recorder.errorMessage;
  const examples = EXAMPLES[lang] ?? EXAMPLES.en;

  async function speakText(
    txt: string,
    language?: string,
    what: "greeting" | "answer" | "other" = "other"
  ): Promise<boolean> {
    // Never talk while the mic is open: the mic would hear FLOVA. The text stays on screen.
    if (listeningRef.current) return false;
    if (speaking) {
      ttsRef.current?.stop();
      setSpeaking(false);
      setSpeakingWhat(null);
      return false;
    }
    setSpeaking(true);
    setSpeakingWhat(what);
    spokenRef.current = rememberSpoken(spokenRef.current, txt);
    const res = await ttsRef.current!.speak(txt, language ?? lang);
    lastSpeechEndedAtRef.current = Date.now();
    setSpeaking(false);
    setSpeakingWhat(null);
    if (!res.played && !res.interrupted && res.error) {
      setStatusNotice(res.error);
    }
    return Boolean(res.played && !res.interrupted);
  }

  function startDayStory() {
    autoListensRef.current = 0;
    ttsRef.current?.stop();
    setSpeaking(false);
    setSpeakingWhat(null);
    setError(null);
    setUnclear(null);
    setAnswer(null);
    setDayMode(true);
    setMode("voice");
    if (useBrowserSpeech) {
      handledSpeech.current = "";
      speech.start(lang, { silenceMs: DAY_SILENCE_MS, maxSeconds: DAY_MAX_SECONDS });
    } else {
      void recorder.startRecording();
    }
  }

  function toggleMic() {
    autoListensRef.current = 0;
    // Always silence FLOVA before listening (the speaking flag can lag behind native TTS).
    ttsRef.current?.stop();
    setSpeaking(false);
    setSpeakingWhat(null);
    setError(null);
    setUnclear(null);
    setAnswer(null);
    if (useBrowserSpeech) {
      if (listening) {
        setDayMode(false);
        speech.stop();
      } else {
        setDayMode(false);
        handledSpeech.current = "";
        speech.start(lang);
      }
    } else {
      if (listening) {
        setDayMode(false);
        recorder.stopRecording();
      } else {
        setDayMode(false);
        void recorder.startRecording();
      }
    }
  }

  return (
    <Screen title="Add by voice" subtitle="Speak in your language. You'll review before anything is saved.">
      <Segmented
        value={mode}
        onChange={(m) => {
          if (listening) toggleMic();
          setMode(m);
        }}
        options={[
          { value: "voice", label: "Voice" },
          { value: "type", label: "Type" },
        ]}
      />

      <div className="-mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar" aria-label="Language">
        {LANGS.map((l) => (
          <Chip key={l.value} active={lang === l.value} onClick={() => chooseLang(l.value)}>
            {l.label}
          </Chip>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            Replies in:{" "}
            <strong className="text-ink">
              {replyLang ? REPLY_LANGUAGES[replyLang] ?? replyLang : "the language you speak"}
            </strong>
          </span>
          {replyLang ? (
            <button
              type="button"
              onClick={() => {
                saveReplyLanguage(null);
                setReplyLang(null);
              }}
              className="underline font-semibold text-brand-700"
            >
              Use my language
            </button>
          ) : (
            <span className="text-ink-muted">Say “reply in Kannada” to choose.</span>
          )}
        </div>
        <Chip
          active={keepListening}
          onClick={() => {
            const next = !keepListening;
            setKeepListening(next);
            saveKeepListening(next);
          }}
        >
          Keep listening
        </Chip>
      </div>

      {advisorGreeting ? (
        <Card tone="soft" className="px-4 py-3 flex items-center justify-between gap-3">
          <p className="text-[13px] text-ink-soft leading-5">{advisorGreeting}</p>
          <button
            type="button"
            onClick={() => void speakText(advisorGreeting, undefined, "greeting")}
            className="min-h-[44px] shrink-0 text-xs font-semibold text-brand-700 px-2.5 py-1 rounded-full bg-white border border-line"
            aria-label={speaking && speakingWhat === "greeting" ? "Stop greeting" : "Listen to greeting"}
          >
            {speaking && speakingWhat === "greeting" ? "■ Stop" : "🔊"}
          </button>
        </Card>
      ) : null}

      {mode === "voice" ? (
        <Card className="p-6 flex flex-col items-center text-center">
          <div className="relative w-[168px] h-[168px] flex items-center justify-center">
            {listening ? (
              <>
                <span className="absolute inset-0 rounded-full bg-brand-200 animate-pulseRing" />
                <span className="absolute inset-3 rounded-full bg-brand-100 animate-pulseRing [animation-delay:400ms]" />
              </>
            ) : (
              <span className="absolute inset-0 rounded-full bg-brand-50" />
            )}
            <button
              type="button"
              disabled={busy || !canRecord}
              onClick={toggleMic}
              aria-label={listening ? "Stop" : "Start speaking"}
              className={cx(
                "relative w-[120px] h-[120px] rounded-full flex items-center justify-center text-white shadow-fab transition-transform active:scale-95 disabled:opacity-60",
                listening ? "bg-red-600" : "bg-brand-700"
              )}
            >
              {listening ? <IconStop size={40} /> : <IconMic size={48} />}
            </button>
          </div>

          <div className="min-h-[72px] mt-4 w-full flex flex-col items-center justify-center">
            {busy ? (
              <p className="text-[15px] font-semibold text-brand-800 inline-flex items-center gap-2">
                <IconSparkle size={18} className="animate-spin [animation-duration:2s]" /> Understanding…
              </p>
            ) : listening ? (
              <>
                <p className="text-[15px] font-semibold text-brand-800">Listening… {secs > 0 ? `0:${String(secs).padStart(2, "0")}` : ""}</p>
                {liveText ? (
                  <p className="mt-2 text-[15px] text-ink leading-6 break-words max-w-full">“{liveText}”</p>
                ) : (
                  <div className="mt-2 flex items-center gap-[3px] h-5" aria-hidden="true">
                    {Array.from({ length: 24 }).map((_, i) => (
                      <span key={i} className="w-[3px] h-full rounded-full bg-brand-600 animate-wave origin-center" style={{ animationDelay: `${(i * 70) % 700}ms` }} />
                    ))}
                  </div>
                )}
                <p className="mt-2 text-xs text-ink-muted">Speak naturally — stops automatically when you pause, or tap to stop</p>
              </>
            ) : (
              <p className="text-[15px] font-semibold text-ink-soft">{canRecord ? "Tap and speak" : "Voice isn't supported in this browser. Use Type."}</p>
            )}
          </div>
          {micError ? (
            <div className="mt-2 flex flex-col items-center gap-1">
              <p className="text-xs text-red-700">{micError}</p>
              <button type="button" onClick={() => setMode("type")} className="text-xs font-semibold text-brand-700 underline">
                Switch to Type
              </button>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card className="p-4 space-y-3">
          <label htmlFor="voice-text" className="block text-[13px] font-semibold text-ink-soft">
            Type what happened, in any language
          </label>
          <textarea
            id="voice-text"
            rows={3}
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            placeholder={examples[1] ?? "e.g. Spent 150 on food"}
            className="w-full rounded-xl border border-line bg-white p-3.5 text-[15px] outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100 resize-none"
          />
          <Button onClick={() => text.trim() && run({ text: text.trim() })} loading={busy} disabled={!text.trim()} icon={<IconSparkle size={18} />}>
            Understand
          </Button>
        </Card>
      )}

      {mode === "voice" ? (
        dayMode && listening ? (
          <Card tone="soft" className="p-4 space-y-1">
            <p className="text-[13px] font-semibold text-ink">
              Say everything you earned and spent today. Take your time; pause when you are done.
            </p>
            <p className="text-xs text-ink-muted">
              e.g. “{EXAMPLES[lang] ? examples.slice(0, 2).join(", ") : "Earned 1200 from Swiggy, petrol 200, lunch 80"}”
            </p>
          </Card>
        ) : (
          <Button variant="secondary" disabled={busy || listening || !canRecord} onClick={startDayStory}>
            Tell me your day
          </Button>
        )
      ) : null}

      {aiOffline && !error ? (
        <Notice tone="warn" title="FLOVA AI is offline">
          Using basic on-device matching (English, Hindi, Kannada, Tamil, Telugu, Urdu). Simple phrases with an amount work best.
        </Notice>
      ) : null}
      {error ? <Notice tone="danger" title="Couldn't process that">{error}</Notice> : null}
      {movementNotice ? (
        <Notice
          tone="warn"
          title="Loan or transfer, not saved"
          action={
            movementNotice.people ? (
              <Link
                to="/people"
                className="inline-flex min-h-[44px] items-center rounded-full bg-white border border-amber-300 px-3.5 text-xs font-semibold text-amber-950"
              >
                Open People →
              </Link>
            ) : undefined
          }
        >
          {movementNotice.text}
        </Notice>
      ) : null}
      {statusNotice ? <Notice tone="info" title="Voice assistant">{statusNotice}</Notice> : null}
      {billOffer ? (
        <Notice
          tone="info"
          action={
            <Link
              to="/commitments"
              state={billOffer}
              className="inline-flex min-h-[44px] items-center rounded-full bg-white border border-line px-3.5 text-xs font-semibold text-ink"
            >
              Set up bill
            </Link>
          }
        >
          This comes back every time. Set it up as a repeating bill?
        </Notice>
      ) : null}
      {sessionState.pending_action && sessionState.confirmation_status === "awaiting_confirmation" ? (
        <Card tone="brand" className="p-4 space-y-3" aria-label="Pending transaction review">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-800">Review before saving</p>
            <span className="text-xs text-ink-soft">{sessionState.pending_action.draft.date}</span>
          </div>
          <p className="text-[16px] font-bold text-ink">
            {sessionState.pending_action.draft.type === "income" ? "Income" : "Expense"} · ₹{sessionState.pending_action.draft.amount}
          </p>
          <p className="text-[13px] text-ink-soft">
            Category: {sessionState.pending_action.draft.category || "other"}
            {sessionState.pending_action.draft.type === "expense" && sessionState.pending_action.draft.expenseType
              ? ` · ${sessionState.pending_action.draft.expenseType}`
              : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              loading={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const res = await applyConfirmTransition(sessionState, "Yes, save it.", confirmCandidateTransaction);
                setBusy(false);
                if (res.status === "confirmed") {
                  const amt = sessionState.pending_action?.draft.amount;
                  updateSession(res.state);
                  setStatusNotice(`Saved ₹${amt} transaction.`);
                } else {
                  setError(res.error || "Could not save transaction.");
                }
              }}
            >
              Confirm &amp; Save
            </Button>
            <Link
              to="/add"
              state={{
                origin: "voice",
                candidateId: sessionState.pending_action.candidateId,
                draft: sessionState.pending_action.draft,
                aiNote: "Review and edit before saving.",
              } satisfies ReviewState}
              className="inline-flex min-h-[44px] items-center rounded-xl border border-line bg-white px-3.5 text-xs font-semibold text-ink"
            >
              Edit details
            </Link>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                const res = applyCancelTransition(sessionState, "Cancel");
                updateSession(res.state);
                setStatusNotice("Cancelled. Nothing was saved.");
              }}
            >
              Cancel
            </Button>
          </div>
        </Card>
      ) : null}
      {unclear ? (
        <Notice
          tone="warn"
          title={sessionState.pendingClarification ? "One quick detail" : "Let's try that again"}
          action={
            sessionState.pendingClarification ? (
              <Link
                to="/add"
                state={{
                  origin: "voice",
                  candidateId: sessionState.pendingClarification.candidateId,
                  draft: sessionState.pendingClarification.draft,
                  aiNote: "Review and fill in the missing details before saving.",
                } satisfies ReviewState}
                className="inline-flex min-h-[44px] items-center rounded-full bg-white border border-amber-300 px-3.5 text-xs font-semibold text-amber-950"
              >
                Review &amp; edit →
              </Link>
            ) : undefined
          }
        >
          {unclear}
        </Notice>
      ) : null}

      {/* Compact 3-chip suggested prompt strip (deterministic, zero API cost) */}
      <div className="flex flex-wrap gap-2" aria-label="Suggested financial questions">
        {SUGGESTED_PROMPTS.map((prompt) => (
          <Chip
            key={prompt}
            onClick={() => void run({ text: prompt })}
          >
            {prompt}
          </Chip>
        ))}
      </div>

      {answer ? (
        <Card tone="brand" className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            {answer.q ? <p className="text-xs text-brand-800">You asked: “{answer.q}”</p> : <span />}
            <button
              type="button"
              onClick={() => void speakText(`${answer.r.answer}. ${answer.r.details.join(". ")}`, undefined, "answer")}
              className="min-h-[44px] text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 px-3 py-1 rounded-full flex items-center gap-1 border border-brand-200"
              aria-label={speaking && speakingWhat === "answer" ? "Stop speaking" : "Listen to answer"}
            >
              {speaking && speakingWhat === "answer" ? "■ Stop" : "🔊 Listen"}
            </button>
          </div>
          <p className="text-[15px] font-semibold text-ink">{answer.r.answer}</p>
          {answer.r.details.length ? (
            <ul className="text-[13px] text-ink-soft list-disc pl-5 space-y-0.5">
              {answer.r.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {answer?.r.allocationResult ? (
        <MoneyAllocationCard
          allocation={answer.r.allocationResult}
          title="Allocation breakdown"
        />
      ) : null}

      <Card tone="soft" className="p-4">
        <p className="text-[13px] font-semibold text-ink-soft mb-2">Try saying</p>
        <div className="flex flex-wrap gap-2">
          {examples.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                setMode("type");
                setText(e);
              }}
              className="min-h-8 py-1 px-3 rounded-full bg-white border border-line text-[13px] text-ink-soft hover:border-brand-200 text-left"
            >
              “{e}”
            </button>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Link to="/add" className="h-12 rounded-xl border border-line bg-white flex items-center justify-center gap-2 text-sm font-semibold text-ink">
          <IconKeyboard size={18} /> Enter manually
        </Link>
        <Link to="/catch" className="h-12 rounded-xl border border-line bg-white flex items-center justify-center gap-2 text-sm font-semibold text-ink">
          <IconImage size={18} /> Scan a receipt
        </Link>
      </div>
    </Screen>
  );
}
