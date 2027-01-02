// Add by voice — speak or type in your language. Speech becomes text (browser recogniser, or
// Groq Whisper via the process-voice Edge Function), then the AI layer *suggests* a transaction.
// Every result opens a review screen; nothing is saved here.
import { amountsSaid } from "../voice/amountsSaid";
import { usualDailyCostPaise } from "../app/dailyCost";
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
  type PendingAction,
} from "../ai/sessionContext";
import { isFollowUp, recentExchanges } from "../ai/agents/followUp";
import { closeCommitmentOccurrence, confirmCandidateTransaction } from "../services/data";
import { findOpenBillForPayment, readBillAnswer } from "../voice/billPayment";
import { listGroupSplits } from "../services/groupExpenses";
import { executeFinancialTool, formatSlowWeekAnswer, planFinancialQuery, type SlowWeekStatusToolData } from "../ai/financialTools";
import { toPaise } from "../lib/money";
import { buildVoiceAdvisorGreeting } from "../app/financialAdvisor";
import { paiseToInput, rupeeStringToInput } from "../app/moneyText";
import { useFinancialIntelligence } from "../app/useFinancialIntelligence";
import { refreshReminders } from "../notifications/reminderScheduler";
import { keepForSlowWeek, useFromSlowWeek } from "../stability/slowWeekActions";
import { useStabilityData } from "../stability/useStabilityData";
import { parseSlowWeekCommand } from "../stability/slowWeekCommand";
import { findSlowWeekPot } from "../stability/weekPattern";
import {
  confirmDebtRepayment,
  matchOwedDebtByName,
  prepareDebtRepaymentOffer,
  type DebtRepaymentOffer,
  type OwedDebtCandidate,
} from "../stability/debtRepaymentVoice";
import { listPeerDebts, listPeople } from "../services/peerDebts";
import { useSession } from "../auth/useSession";
import type { ExpenseType, Paise } from "../types/contracts";
import type { QueuedReviewCandidate, ReviewState } from "./AddScreen";
import type { CommitmentPrefillState } from "./CommitmentsScreen";
import { todayLocalISO } from "../data/dates";
import { processVoice, resolveFinancialQuery, type QueryResolutionResult, type VoiceProcessResult } from "../services/voice";
import { createTtsController } from "../services/tts";
import { useAudioRecorder } from "../voice/useAudioRecorder";
import { useSpeechToText } from "../voice/useSpeechToText";
import { detectMoneyMovements, extractTransaction, isMoneyRecordStatement } from "../voice/extractTransaction";
import {
  countMissingPaymentMethod,
  fillStatedDetails,
  isVagueNote,
  nextBatchAsk,
  dropCopiedNote,
  readExpenseType,
  readInflowReply,
  readPaymentMethod,
  type BatchAsk,
} from "../voice/batchFollowUp";
import {
  fundsChoices,
  fundsQuestion,
  fundsShortFor,
  readFundsAnswer,
  splitByFunds,
  type FundsAnswer,
  type KnownMoney,
} from "../voice/fundsCheck";
import {
  actionQuestion,
  actionQuickAnswers,
  actionTakesText,
  applyActionAnswer,
  describeAction,
  detectVoiceActions,
  nextActionAsk,
  type ActionAsk,
  type SavedUdhaar,
  type VoiceAction,
  readCashOrBank,
} from "../voice/voiceActions";
import { localAmountQuestion, localConfirmLine, localRetryPrefix } from "../voice/voiceActionText";
import { saveVoiceAction } from "../voice/voiceActionSave";
import { listWishGoals } from "../services/wish";
import { detectPaidRepeatingBill } from "../voice/billSetup";
import { isLoanTaking } from "../voice/loanSetup";
import { isQuestionUtterance, readTransferDirection, stripMovementSuggestions } from "../voice/moneyMovement";
import { askFlova, prefersAgentAnswer, resolveAnswerLanguage } from "../services/askFlova";
import { isEchoOfAssistant, rememberSpoken, type SpokenLine } from "../voice/echoGuard";
import {
  detectReplyLanguageCommand,
  readReplyLanguage,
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
  batchConfirmLine,
  batchSavedLine,
  batchAskLine,
  type DraftKind,
} from "../voice/voiceMessages";
import { useDataVersion } from "../data/DataVersionProvider";
import { formatINR } from "../lib/money";
import { categoryLabel } from "../app/categories";
import { Button, Notice, cx, formatDay } from "../ui/kit";
import { MoneyAllocationCard } from "../components/MoneyAllocationCard";
import { IconCalendar, IconKeyboard, IconMic, IconSparkle, IconStop, IconUser, IconVolume, IconWallet, IconWish } from "../ui/icons";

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


const DAY_SILENCE_MS = 4000;
const DAY_MAX_SECONDS = 90;

type BatchCandidate = NonNullable<VoiceProcessResult["candidates"]>[number];

function batchTotals(items: BatchCandidate[]): { inPaise: Paise; outPaise: Paise } {
  let inPaise = 0;
  let outPaise = 0;
  for (const c of items) {
    const amt = c.amountPaise ?? c.amount_paise ?? 0;
    if (c.type === "income") inPaise += amt;
    else outPaise += amt;
  }
  return { inPaise, outPaise };
}

/** What is still missing before an entry can be saved (never guessed for the user). */
function batchItemProblem(c: BatchCandidate): string | null {
  const amt = c.amountPaise ?? c.amount_paise ?? null;
  if (!amt || amt <= 0) return "amount missing";
  if (!c.type) return "money in or out?";
  if (c.type === "expense" && (!c.ownership || c.ownership === "mine") && !c.expenseType && !c.expense_type) return "home or work?";
  return null;
}

type PendingBatch = {
  items: BatchCandidate[];
  review: ReviewState;
  asking: BatchAsk | null;
  /** Udhaar, savings, wishes, bills, coming money, cash count: saved with the entries on "yes". */
  actions: VoiceAction[];
  actionAsk: ActionAsk | null;
};


/** Records money (income, spending, udhaar, savings, a wish, a bill) rather than asking about it. */

// Money words that make a reply a new entry rather than an answer to the open question.
const STRONG_RECORD_RE =
  /\b(spent|spend|earned|earn|got|received|paid|pay|bought|buy|saved|save|lent|lend|borrowed|owe|owes|gave|took|bill|emi|rent|salary|income|kamaya|kamaye|kharch|kharcha|kharche|diya|diye|liya|liye|bachaya|bachaye)\b|खर्च|कमाए|कमाया|दिया|दिए|लिया|लिए|बचाए|बचाया|बिल|किराया|ಖರ್ಚು|ಗಳಿಸಿ|ಕೊಟ್ಟೆ|ತಗೊಂಡೆ|ಉಳಿಸಿದೆ|ಬಿಲ್|ಬಾಡಿಗೆ|செலவு|சம்பாதி|கொடுத்தேன்|வாங்கினேன்|சேமித்தேன்|பில்|வாடகை|ఖర్చు|సంపాది|ఇచ్చాను|తీసుకున్నాను|దాచాను|బిల్|అద్దె/i;

/** A whole new money sentence ("I want to buy a phone for 8000"), not a fix to the open entry ("no, 800"). */
function isFreshStatement(text: string): boolean {
  if (!isRecordStatement(text) || !mentionsAmount(text)) return false;
  return !/\b(no|not|change|make it|actually|instead|wrong|correct|it was|it's|it is|only)\b/i.test(text);
}

function isRecordStatement(text: string): boolean {
  if (isMoneyRecordStatement(text)) return true;
  return detectVoiceActions(text, todayLocalISO(), { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null }).actions.length > 0;
}

function batchItemLabel(c: BatchCandidate): string {
  const note = (c.description ?? "").trim();
  return note && !isVagueNote(note) ? note : categoryLabel(c.category || "other").toLowerCase();
}

const QUICK_CATEGORIES: Array<{ value: string; label: string }> = [
  { value: "food", label: "Food" },
  { value: "fuel", label: "Fuel" },
  { value: "rent", label: "Rent" },
  { value: "phone", label: "Phone" },
  { value: "transport", label: "Travel" },
  { value: "groceries", label: "Groceries" },
  { value: "medical", label: "Medical" },
  { value: "vehicle", label: "Repair" },
];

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
  const { data: intel, rawInput, transactions: recentTx, wishGoals, reload: reloadIntel } = useFinancialIntelligence({ horizonDays: 7 });
  const stability = useStabilityData(userId, todayLocalISO());
  const [slowWeekOffer, setSlowWeekOffer] = useState<{
    action: "keep" | "use";
    amountPaise: number;
    cappedFromPaise: number | null;
  } | null>(null);
  const [slowWeekSaving, setSlowWeekSaving] = useState(false);
  const [debtRepayPicker, setDebtRepayPicker] = useState<{
    requestedPaise: number;
    candidates: OwedDebtCandidate[];
  } | null>(null);
  const [debtRepayOffer, setDebtRepayOffer] = useState<DebtRepaymentOffer | null>(null);
  const [debtRepaySaving, setDebtRepaySaving] = useState(false);
  const runway = intel?.runway ?? null;
  const [mode, setMode] = useState<"voice" | "type">("voice");
  // Read at the moment the mic would open (after FLOVA finishes speaking), not when the sentence began:
  // choosing Type, or tapping into any text box, means the mic never opens on its own.
  const modeRef = useRef<"voice" | "type">("voice");
  modeRef.current = mode;
  const typingRef = useRef(false);
  const canAutoListen = () => modeRef.current === "voice" && !typingRef.current;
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
  const [aiOfflineWhy, setAiOfflineWhy] = useState<string | null>(null);
  const [replyLang, setReplyLang] = useState<string | null>(readReplyLanguage);
  const [keepListening, setKeepListening] = useState<boolean>(readKeepListening);
  const [showLangs, setShowLangs] = useState(false);
  // Several entries from one sentence wait here for one "yes" (voice or tap), like a single draft.
  const [batch, setBatch] = useState<PendingBatch | null>(null);
  const [actionReply, setActionReply] = useState("");
  const batchRef = useRef<PendingBatch | null>(null);
  const { bump } = useDataVersion();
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
  const advisorGreeting = buildVoiceAdvisorGreeting(intel?.advisorBriefing ?? null, lang);

  // Sync ephemeral session with user identity & cancel TTS on unmount / background
  useEffect(() => {
    setSessionState(getAssistantSession(userId, lang));
  }, [userId, lang]);

  // Replies arrive a second or two late. Once the person has left this screen, nothing more is said.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      ttsRef.current?.stop();
    };
  }, []);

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

  /** Saves every waiting entry with its stable candidate id (idempotent on retry). Returns how many were saved. */
  // "Yes, save" said and tapped at once must run one save, not two.
  const savingRef = useRef(false);
  async function saveBatch(): Promise<number> {
    if (savingRef.current) return 0;
    savingRef.current = true;
    try {
      return await saveBatchOnce();
    } finally {
      savingRef.current = false;
    }
  }

  async function saveBatchOnce(): Promise<number> {
    const current = batchRef.current;
    if (!current) return 0;
    if (current.asking || current.actionAsk) {
      setError("Answer the question above first.");
      return 0;
    }
    const problem = current.items.map(batchItemProblem).find(Boolean);
    if (problem) {
      setError(`One entry needs a detail (${problem}). Tap Change to fix it.`);
      return 0;
    }
    setBusy(true);
    setError(null);
    let saved = 0;
    const leftItems: BatchCandidate[] = [];
    const leftActions: VoiceAction[] = [];
    const problems: string[] = [];
    for (const c of current.items) {
      try {
        await confirmCandidateTransaction({
          ...c,
          id: c.id || c.candidate_id,
          transcript: c.transcript || current.review.transcript || "",
          needsReview: false,
          missingFields: [],
        });
        saved += 1;
        if (c.billConfirmed && c.billMatch) {
          try {
            // Safe to call twice; a repeating bill gets its next one in the same step.
            await closeCommitmentOccurrence(c.billMatch.id, "paid");
          } catch {
            problems.push(`Saved the spending, but could not mark ${c.billMatch.title} paid. Mark it in Bills.`);
          }
        }
      } catch (err) {
        leftItems.push(c);
        problems.push(err instanceof Error ? err.message : "Could not save an entry.");
      }
    }
    const cache = { people: null };
    for (const a of current.actions) {
      try {
        await saveVoiceAction(a, cache);
        saved += 1;
      } catch (err) {
        leftActions.push(a);
        problems.push(err instanceof Error ? err.message : "Could not save this.");
      }
    }
    setBusy(false);
    if (saved > 0) bump();
    if (leftItems.length || leftActions.length) {
      // Keep only what failed, so a retry never saves the rest twice.
      setPendingBatch({ ...current, items: leftItems, actions: leftActions, asking: null, actionAsk: null });
      setError(problems.join(" "));
      return 0;
    }
    setPendingBatch(null);
    return saved;
  }

  function setPendingBatch(next: PendingBatch | null) {
    batchRef.current = next;
    setBatch(next);
  }

  /** Line to speak for the current batch: the open question, or the "confirm all" line. */
  function batchPromptLine(b: PendingBatch, l: string): string {
    if (b.asking?.field === "funds") {
      const s = fundsShortFor(b.items, b.asking.index, knownMoney(), b.actions);
      if (s) return fundsQuestion(s, l);
    }
    if (b.asking && b.asking.field !== "funds") {
      const c = b.items[b.asking.index];
      const label = b.asking.field === "bill" && c.billMatch ? c.billMatch.title.toLowerCase() : batchItemLabel(c);
      return batchAskLine(l, b.asking.field, c.amountPaise ?? c.amount_paise ?? 0, label, c.type === "income");
    }
    if (b.actionAsk) return actionQuestion(b.actions[b.actionAsk.index], b.actionAsk.field, l);
    if (b.actions.length === 0) {
      const t = batchTotals(b.items);
      return batchConfirmLine(l, b.items.length, t.inPaise, t.outPaise);
    }
    const total = b.items.length + b.actions.length;
    if (total === 1) {
      const d = describeAction(b.actions[0]);
      const amt = d.amountPaise ? ` ${formatINR(d.amountPaise)}` : "";
      return localConfirmLine(l, 1, `${d.title}${amt}`) ?? `${d.title}, ${d.detail.toLowerCase()}${amt}. Say "confirm" to save it, or "discard".`;
    }
    return localConfirmLine(l, total, "") ?? `I heard ${total} things. Say "confirm" to save all of them, or "discard".`;
  }

  /** Cash, bank and "not marked" as Home shows them; null before the first cash count. */
  function knownMoney(): KnownMoney | null {
    if (!intel || intel.cashBalancePaise === null || intel.bankBalancePaise === null) return null;
    return { cashPaise: intel.cashBalancePaise, bankPaise: intel.bankBalancePaise, unmarkedPaise: intel.unallocatedDeltaPaise ?? 0 };
  }

  /** Udhaar already saved (to ask before saving the same one twice). */
  function savedUdhaar(): SavedUdhaar[] {
    return (rawInput?.peerDebts ?? [])
      .filter((d) => d.status === "active" || d.status === "partially_settled")
      .map((d) => ({ personName: d.personName, direction: d.direction, totalAmountPaise: d.totalAmountPaise, dueDate: d.dueDate, createdAt: d.createdAt }));
  }

  function withAsks(b: Omit<PendingBatch, "asking" | "actionAsk">): PendingBatch {
    return {
      ...b,
      asking: nextBatchAsk(b.items, knownMoney(), b.actions),
      actionAsk: nextActionAsk(b.actions, savedUdhaar(), todayLocalISO()),
    };
  }

  /** "My bank had more" / "part cash, part bank" / "udhaar or loan" for a spend bigger than FLOVA's count. */
  function answerFunds(answer: FundsAnswer, spoken: boolean, l: string) {
    const cur = batchRef.current;
    if (!cur || cur.asking?.field !== "funds") return;
    const index = cur.asking.index;
    const s = fundsShortFor(cur.items, index, knownMoney(), cur.actions);
    const item = cur.items[index];
    let items = cur.items;
    let actions = cur.actions;
    if (answer === "split" && s?.canSplit) {
      items = [...items.slice(0, index), ...splitByFunds(item, s, crypto.randomUUID()), ...items.slice(index + 1)];
    } else {
      items = items.map((c, i) => (i === index ? { ...c, fundsAnswer: answer === "split" ? "had_more" : answer } : c));
      if (answer === "borrowed") {
        // Who gave it, how much and whether it came in cash or to the bank are asked next, never guessed.
        actions = [
          ...actions,
          { kind: "udhaar", id: crypto.randomUUID(), direction: "you_owe", person: null, amountPaise: null, dueDate: null, heard: `borrowed for ${batchItemLabel(item)}` },
        ];
      }
    }
    const next = withAsks({ items, actions, review: cur.review });
    setPendingBatch(next);
    setError(null);
    setUnclear(null);
    const line = batchPromptLine(next, l);
    setStatusNotice(line);
    void speakAndListen(line, spoken, l);
  }

  /**
   * A spoken entry whose amount and home/work are now known moves to the same "Is this right?" sheet as
   * every other entry, so it is asked what it was for, cash or UPI, and whether the money was there.
   * Nothing is saved here. Returns false when the draft is not ready (then the old prompt is used).
   */
  function moveDraftToSheet(session: AssistantSessionState, said: string, spoken: boolean): boolean {
    const p = session.pending_action;
    if (!p) return false;
    const d = p.draft;
    let amountPaise: number | null = null;
    try {
      amountPaise = d.amount ? toPaise(d.amount) : null;
    } catch {
      amountPaise = null;
    }
    if (!amountPaise || amountPaise <= 0) return false;
    const heard = [...session.turns].reverse().find((t) => t.role === "user" && t.intent === "transaction")?.text || said;
    const [item] = fillStatedDetails(
      [
        {
          id: p.candidateId,
          candidate_id: p.candidateId,
          transcript: heard,
          type: d.type,
          amountPaise,
          amount_paise: amountPaise,
          category: d.category || "other",
          expenseType: d.expenseType || null,
          expense_type: d.expenseType || null,
          ownership: d.ownership,
          date: d.date,
          description: d.note || "",
        } as unknown as BatchCandidate,
      ],
      heard
    );
    updateSession(applyCancelTransition(session).state); // the entry now lives on the sheet
    const review: ReviewState = {
      origin: "voice",
      candidateId: p.candidateId,
      transcript: heard,
      aiNote: `FLOVA heard: “${heard}”. Check it before saving.`,
      draft: d as ReviewState["draft"],
    };
    openOrMergeBatch([item], [], review, heard, spoken);
    return true;
  }

  /** Opens the sheet, or adds to the one already open (a second sentence never replaces the first). */
  function openOrMergeBatch(rawItems: BatchCandidate[], actions: VoiceAction[], review: ReviewState, said: string, spoken: boolean) {
    // An expense that looks like an open bill ("paid rent 3000") is asked about before it is saved.
    const today = todayLocalISO();
    const items = rawItems
      .map((c) => dropCopiedNote(c, said))
      .map((c) => (c.billMatch === undefined ? { ...c, billMatch: findOpenBillForPayment(c, said, rawInput?.commitments, today) } : c));
    const cur = batchRef.current;
    const next = cur
      ? withAsks({ items: [...cur.items, ...items], actions: [...cur.actions, ...actions], review: cur.review })
      : withAsks({ items, actions, review });
    setPendingBatch(next);
    const l = messageLang(said);
    const line = batchPromptLine(next, l);
    setStatusNotice(line);
    void speakAndListen(line, spoken, l);
  }

  /** Fill one action's missing detail (tap, typing or voice). Returns false when the reply did not answer it. */
  function answerAction(reply: string, spoken: boolean, l: string): boolean {
    const cur = batchRef.current;
    if (!cur || !cur.actionAsk) return false;
    const { index, field } = cur.actionAsk;
    const updated = applyActionAnswer(cur.actions[index], field, reply, todayLocalISO());
    if (!updated) return false;
    // "No, the same one": that udhaar is already saved, so it leaves the sheet.
    const actions = cur.actions
      .map((a, i) => (i === index ? updated : a))
      .filter((a) => !(a.kind === "udhaar" && a.again === "same"));
    if (actions.length === 0 && cur.items.length === 0) {
      setPendingBatch(null);
      setError(null);
      setUnclear(null);
      const done = "Okay, it is already saved. I did not add it again.";
      setStatusNotice(done);
      void speakAndListen(done, spoken, "en");
      return true;
    }
    const next = withAsks({ items: cur.items, actions, review: cur.review });
    setPendingBatch(next);
    setError(null);
    setUnclear(null);
    const line = batchPromptLine(next, l);
    setStatusNotice(line);
    void speakAndListen(line, spoken, l);
    return true;
  }

  /** Fill one entry's missing detail (tap or voice), then move to the next question or the confirm line. */
  function answerBatch(patch: Partial<BatchCandidate>, spoken: boolean, l: string, toAllWithoutMethod = false) {
    const cur = batchRef.current;
    if (!cur || !cur.asking) return;
    // "All by cash": the same method for every entry still waiting for one (and only those).
    const items = cur.items.map((c, i) =>
      i === cur.asking!.index ||
      (toAllWithoutMethod && (!c.ownership || c.ownership === "mine") && !c.paymentMethod && !c.payment_method)
        ? { ...c, ...patch }
        : c
    );
    const next: PendingBatch = withAsks({ items, actions: cur.actions, review: cur.review });
    setPendingBatch(next);
    setError(null);
    const line = batchPromptLine(next, l);
    setUnclear(null);
    setStatusNotice(line);
    void speakAndListen(line, spoken, l);
  }

  /** Every reply while a spoken list waits: answers follow-ups, saves on "yes", drops on "no". */
  async function handleBatchReply(text: string, spoken: boolean): Promise<boolean> {
    const cur = batchRef.current;
    if (!cur) return false;
    const command = normalizeCommandText(text);
    const l = messageLang(text);
    // A new money sentence while the sheet waits ("and spent 300 more"): add it, do not treat it as noise.
    const isNewStatement = isRecordStatement(text) && mentionsAmount(text) && !isConfirmCommand(command);
    // Only a sentence with its own money word ("spent 300 on tea", "Ravi owes me 200") is new. A bare
    // "9th of December" or "500" while a question is open is the answer to that question.
    const isStrongStatement = isNewStatement && STRONG_RECORD_RE.test(text);
    const wantsCancel = /\b(cancel|discard|delete|stop|clear)\b/i.test(command);
    if (!cur.asking && cur.actionAsk && !isStrongStatement && !wantsCancel && answerAction(text, spoken, l)) return true;
    if (isDiscardCommand(command) || (!cur.asking && !cur.actionAsk && !isNewStatement && hasNegation(command))) {
      setPendingBatch(null);
      const msg = cancelledLine(l);
      setStatusNotice(msg);
      void speakAndListen(msg, spoken, l);
      return true;
    }
    if (!cur.asking && cur.actionAsk) {
      // "I spent 200 on tea" while asking a name is a new entry, never the name "Spent Tea".
      if (isStrongStatement) return false;
      // Not understood: say so and ask the same question again. Never turn the reply into a new entry.
      const again = localRetryPrefix(l) + batchPromptLine(cur, l);
      setUnclear(again);
      void speakAndListen(again, spoken, l);
      return true;
    }
    if (isStrongStatement || (isNewStatement && !cur.asking)) return false; // added to the open sheet by the normal flow
    if (cur.asking) {
      const isYesOnly = isConfirmCommand(command) || isBareYes(command);
      if (cur.asking.field === "funds") {
        const s = fundsShortFor(cur.items, cur.asking.index, knownMoney(), cur.actions);
        const ans = s ? readFundsAnswer(text, s) : "had_more";
        if (ans) {
          answerFunds(ans, spoken, l);
          return true;
        }
        const again = localRetryPrefix(l) + batchPromptLine(cur, l);
        setUnclear(again);
        void speakAndListen(again, spoken, l);
        return true;
      }
      if (cur.asking.field === "expenseType") {
        const et = readExpenseType(text);
        if (et) {
          answerBatch({ expenseType: et, expense_type: et }, spoken, l);
          return true;
        }
      } else if (cur.asking.field === "bill") {
        const yes = isYesOnly ? true : readBillAnswer(text);
        if (yes !== null) {
          answerBatch({ billConfirmed: yes }, spoken, l);
          return true;
        }
      } else if (cur.asking.field === "paymentMethod") {
        const pm = readPaymentMethod(text);
        if (pm) {
          const all = /\b(all|every|everything|both|sab|sabhi|saare|sare)\b|सब|सभी|ಎಲ್ಲಾ|எல்லா|అన్నీ/iu.test(text);
          answerBatch({ paymentMethod: pm, payment_method: pm }, spoken, l, all);
          return true;
        }
      } else if (cur.asking.field === "inflowCategory") {
        const src = readInflowReply(text);
        if (src) {
          answerBatch({ inflowCategory: src, inflow_category: src }, spoken, l);
          return true;
        }
      } else if (!isYesOnly) {
        const guess = extractTransaction(`spent 1 on ${text}`).transaction?.category;
        const et = readExpenseType(text);
        const note = text.trim().slice(0, 40);
        answerBatch(
          {
            category: guess && guess !== "other" ? guess : "other",
            description: note,
            ...(et ? { expenseType: et, expense_type: et } : {}),
          },
          spoken,
          l
        );
        return true;
      }
      // Not understood: say sorry and ask the same question again, in the person's language.
      const again = localRetryPrefix(l) + batchPromptLine(cur, l);
      setUnclear(again);
      void speakAndListen(again, spoken, l);
      return true;
    }
    if (isConfirmCommand(command) || isBareYes(command)) {
      const ok = await saveBatch();
      if (ok) {
        const msg = batchSavedLine(l, ok);
        setStatusNotice(msg);
        void speakAndListen(msg, spoken, l);
      }
      return true;
    }
    const msg = localRetryPrefix(l) + batchPromptLine(cur, l);
    setUnclear(msg);
    void speakAndListen(msg, spoken, l);
    return true;
  }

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
          voiceMode: modeRef.current === "voice",
          browserSpeech: useBrowserSpeech,
          visible: typeof document === "undefined" || document.visibilityState === "visible",
          autoListens: autoListensRef.current,
        })
      ) {
        return;
      }
      if (!canAutoListen()) return;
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

  /** A missing detail asked again, with "sorry", in the person's language (never an English-only prompt). */
  function missingAgainLine(pa: PendingAction | null | undefined, l: string): string {
    if (!pa) return localRetryPrefix(l) + localAmountQuestion(l);
    if (pa.missingFields.includes("amount")) return localRetryPrefix(l) + localAmountQuestion(l);
    let amount = 0;
    try {
      amount = toPaise(pa.draft.amount);
    } catch {
      amount = 0;
    }
    return localRetryPrefix(l) + batchAskLine(l, "expenseType", amount, pa.draft.category || "", false);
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

  // Questions are said aloud whether the person spoke or typed ("किस चीज़ पर खर्च किया?"); the mic
  // opens for the reply only after speaking (shouldListenForReply checks `spoken`).
  function speakAuto(txt: string, _spoken: boolean, language?: string) {
    if (!txt.trim()) return;
    void speakText(txt, language);
  }

  async function speakAndListen(txt: string, spoken: boolean, language?: string) {
    if (!txt.trim()) return;
    const played = await speakText(txt, language);
    if (
      !shouldListenForReply({
        spoken,
        keepListening,
        played,
        voiceMode: modeRef.current === "voice",
        browserSpeech: useBrowserSpeech,
        visible: typeof document === "undefined" || document.visibilityState === "visible",
        autoListens: autoListensRef.current,
      })
    ) {
      return;
    }
    if (listeningRef.current || !canAutoListen()) return;
    autoListensRef.current += 1;
    handledSpeech.current = "";
    speech.start(lang, { ...FOLLOW_UP_LISTEN, quiet: true });
  }

  async function speakAnswer(txt: string, spoken: boolean, language?: string) {
    if (!spoken || !txt.trim()) return;
    const played = await speakText(txt, language, "answer");
    const live = getAssistantSession(userId, lang);
    const go = shouldListenAgain({
      spoken,
      keepListening,
      played,
      hasPendingAction: Boolean(live.pending_action),
      voiceMode: modeRef.current === "voice",
      browserSpeech: useBrowserSpeech,
      visible: typeof document === "undefined" || document.visibilityState === "visible",
      autoListens: autoListensRef.current,
    });
    if (!go || listeningRef.current || !canAutoListen()) return;
    autoListensRef.current += 1;
    handledSpeech.current = "";
    speech.start(lang, { ...FOLLOW_UP_LISTEN, quiet: true });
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
        stability: stability.loaded
          ? {
              transactions: stability.transactions,
              wishGoals,
              peerDebts: stability.peerDebts,
              debtSettlements: stability.debtSettlements,
              groupSplits: stability.groupSplits,
              loans: stability.loans,
            }
          : null,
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
        // With a question open, say sorry and ask it again (never go quiet); otherwise only show the note.
        if (batchRef.current) {
          const l = messageLang(trimmedText);
          const again = localRetryPrefix(l) + batchPromptLine(batchRef.current, l);
          setUnclear(again);
          void speakAndListen(again, true, l);
        } else {
          setStatusNotice("That sounded like FLOVA's own voice, so nothing was done. Please speak again.");
        }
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

      // 0b. Entries waiting in the sheet: answer follow-ups, "yes" saves all, "no" drops all.
      // A new money sentence falls through and is added to the open sheet by the normal flow.
      if (trimmedText && batchRef.current && (await handleBatchReply(trimmedText, Boolean(input.spoken)))) return;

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
            if (moveDraftToSheet(updated, trimmedText, Boolean(input.spoken))) return;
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
            const l = messageLang(trimmedText);
            const prompt = missingAgainLine(clar.state.pending_action, l);
            setUnclear(prompt);
            void speakAndListen(prompt, Boolean(input.spoken), l);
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
            bump();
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
          if (corrRes.updatedFields.length > 0 && !isFreshStatement(trimmedText)) {
            updateSession(appendTurn(corrRes.state, { role: "user", text: trimmedText, intent: "correct" }));
            const updatedDraft = corrRes.state.pending_action?.draft ?? workingSession.pending_action.draft;
            const { kind, amount } = draftSummary(updatedDraft);
            const l = messageLang(trimmedText);
            const msg = confirmOrDiscardLine(l, kind, amount);
            setStatusNotice(msg);
            void speakAndListen(msg, Boolean(input.spoken), l);
            return;
          }
          if (confRes.status === "rejected_ambiguous" && !isFreshStatement(trimmedText) && !/\b(spent|earned|paid|received|bought|what|how|show|tell)\b/i.test(trimmedText)) {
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


      // 2. Try deterministic Phase 6A financial tool / follow-up query resolution first for text queries
      if (trimmedText && !input.blob) {
        // "Keep 1000 for slow week" / "use 500 from slow week money" are actions, not questions.
        const isRecordNotQuestion =
          isRecordStatement(trimmedText) || parseSlowWeekCommand(trimmedText) !== null || isLoanTaking(trimmedText);
        if (!isRecordNotQuestion && planFinancialQuery({ text: queryText })?.category === "slow_week_status") {
          const resTool = executeFinancialTool("get_slow_week_status", {}, {
            userId,
            snapshot: intel,
            runwayInput: rawInput,
            transactions: stability.transactions,
            wishGoals,
            peerDebts: stability.peerDebts,
            debtSettlements: stability.debtSettlements,
            groupSplits: stability.groupSplits,
            loans: stability.loans,
          });
          const ans =
            resTool.ok && resTool.status !== "unavailable"
              ? formatSlowWeekAnswer(resTool.data as SlowWeekStatusToolData, lang === "hi" ? "hi" : "en")
              : "Slow-week status is unavailable right now. Complete a check-in first.";
          const resolved: QueryResolutionResult = {
            queryType: "slow_week_status",
            status: resTool.ok && resTool.status !== "unavailable" ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
            answer: ans,
            details: [],
          };
          let nextSess = appendTurn({ ...workingSession, pendingClarification: null }, { role: "user", text: trimmedText, intent: "financial_query", queryType: resolved.queryType });
          nextSess = appendTurn(nextSess, { role: "assistant", text: resolved.answer, intent: "financial_query", queryType: resolved.queryType });
          updateSession(nextSess);
          setAnswer({ q: trimmedText, r: resolved });
          void speakAnswer(resolved.answer, Boolean(input.spoken));
          return;
        }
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
        if (isQuestionUtterance(trimmedText) && !isRecordNotQuestion) {
          await answerWithAgents(trimmedText, Boolean(input.spoken), seq);
          return;
        }
      }

      if (trimmedText && !input.blob && isFollowUp(trimmedText) && !parseSlowWeekCommand(trimmedText) && recentExchanges(workingSession.turns, Date.now()).length > 0) {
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
      setAiOfflineWhy(offline ? res.offlineReason ?? null : null);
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
      if (batchRef.current) {
        const l = messageLang(said);
        const again = localRetryPrefix(l) + batchPromptLine(batchRef.current, l);
        setUnclear(again);
        void speakAndListen(again, true, l);
      } else {
        setStatusNotice("That sounded like FLOVA's own voice, so nothing was done. Please speak again.");
      }
      return;
    }
    // Recorded audio (no browser speech): replies to the open sheet arrive here.
    if (batchRef.current && said && (await handleBatchReply(said, spoken))) return;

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
          const resolvedState = appendTurn(clar.state, { role: "user", text: said, intent: "clarification" });
          updateSession(resolvedState);
          if (moveDraftToSheet(resolvedState, said, spoken)) return;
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
          const l = messageLang(said);
          const prompt = missingAgainLine(clar.state.pending_action, l);
          setUnclear(prompt);
          void speakAndListen(prompt, spoken, l);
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
        if (corrRes.updatedFields.length > 0 && !isFreshStatement(said)) {
          updateSession(appendTurn(corrRes.state, { role: "user", text: said, intent: "correct" }));
          const updatedDraft = corrRes.state.pending_action?.draft ?? liveSession.pending_action.draft;
          const { kind, amount } = draftSummary(updatedDraft);
          const l = messageLang(said);
          const msg = confirmOrDiscardLine(l, kind, amount);
          setStatusNotice(msg);
          void speakAndListen(msg, spoken, l);
          return;
        }
        if (confRes.status === "rejected_ambiguous" && !isFreshStatement(said) && intent !== "financial_query" && intent !== "query") {
          const { kind, amount } = draftSummary(liveSession.pending_action.draft);
          const l = messageLang(said);
          const msg = confirmOrDiscardLine(l, kind, amount);
          setUnclear(msg);
          void speakAndListen(msg, spoken, l);
          return;
        }
      }
    }

    // Slow-week keep/use and voice udhaar repayment have their own confirm cards; handle them before
    // the generic action detector, which cannot match names like "Anil ko 700 wapas diye".
    if ((intent as string) === "slow_week_keep" || (intent as string) === "slow_week_use") {
      const actionObj = (dto as unknown as { slow_week_action?: { action?: string; amount?: number } }).slow_week_action;
      const rawAmt = typeof actionObj?.amount === "number" ? actionObj.amount : 0;
      const requestedPaise = Math.round(rawAmt * 100);
      if (requestedPaise <= 0) {
        setUnclear("Please say a valid rupee amount.");
        return;
      }
      if ((intent as string) === "slow_week_keep") {
        const cap = Math.max(0, intel?.safeToSpendThisWeekPaise ?? 0);
        if (cap <= 0) {
          const msg = "Your safe-to-spend this week is ₹0, so nothing can be kept right now.";
          setStatusNotice(msg);
          void speakAuto(msg, spoken);
          return;
        }
        const finalPaise = Math.min(requestedPaise, cap);
        setSlowWeekOffer({
          action: "keep",
          amountPaise: finalPaise,
          cappedFromPaise: requestedPaise > cap ? requestedPaise : null,
        });
        const prompt =
          requestedPaise > cap
            ? `Capped at your safe-to-spend (${formatINR(finalPaise)}). Keep ${formatINR(finalPaise)} for a slow week?`
            : `Keep ${formatINR(finalPaise)} for a slow week?`;
        void speakAuto(prompt, spoken);
        return;
      } else {
        const pot = findSlowWeekPot(wishGoals);
        const potBal = pot ? toPaise(pot.saved_amount) : 0;
        if (!pot || potBal <= 0) {
          const msg = "Your slow-week money pot is empty right now.";
          setStatusNotice(msg);
          void speakAuto(msg, spoken);
          return;
        }
        const finalPaise = Math.min(requestedPaise, potBal);
        setSlowWeekOffer({
          action: "use",
          amountPaise: finalPaise,
          cappedFromPaise: requestedPaise > potBal ? requestedPaise : null,
        });
        const prompt =
          requestedPaise > potBal
            ? `Capped at your slow-week money (${formatINR(finalPaise)}). Use ${formatINR(finalPaise)}?`
            : `Use ${formatINR(finalPaise)} from slow-week money?`;
        void speakAuto(prompt, spoken);
        return;
      }
    }

    if ((intent as string) === "debt_repayment") {
      const actionObj = (dto as unknown as { debt_repayment_action?: { amount?: number; person_name?: string | null } }).debt_repayment_action;
      const rawAmt = typeof actionObj?.amount === "number" ? actionObj.amount : 0;
      const requestedPaise = Math.round(rawAmt * 100);
      // Only an amount the person said: never one carried over from an earlier sentence.
      if (requestedPaise <= 0 || (said.trim() && !amountsSaid(said).has(requestedPaise))) {
        setUnclear("How much did you pay back? Say the amount, like 50.");
        return;
      }
      const [debts, people] = await Promise.all([
        listPeerDebts().catch(() => []),
        listPeople().catch(() => []),
      ]);
      const matchRes = matchOwedDebtByName(actionObj?.person_name, debts, people);
      // No plain udhaar, but open group shares (lunch, travel): let the normal confirm card settle them.
      const groupOwed =
        matchRes.status === "owes_nobody" &&
        (await listGroupSplits().catch(() => [])).some((sp) => sp.direction === "you_owe" && sp.remaining_amount_paise > 0);
      if (matchRes.status === "owes_nobody" && !groupOwed) {
        const msg = "You don't owe anyone right now.";
        setStatusNotice(msg);
        void speakAuto(msg, spoken);
        return;
      }
      if (groupOwed) {
        // fall through to the voice actions below
      } else if (matchRes.status === "matched") {
        const offer = {
          ...prepareDebtRepaymentOffer(requestedPaise, matchRes.match.debt, matchRes.match.personName),
          method: readCashOrBank(said),
        };
        setDebtRepayPicker(null);
        setDebtRepayOffer(offer);
        const prompt =
          offer.cappedFromPaise !== null
            ? `Capped at what you owe ${offer.personName} (${formatINR(offer.amountPaise)}). Record ${formatINR(offer.amountPaise)} paid back to ${offer.personName}?`
            : `Record ${formatINR(offer.amountPaise)} paid back to ${offer.personName}? Only after you've paid.`;
        void speakAuto(prompt, spoken);
        return;
      } else {
        setDebtRepayOffer(null);
        setDebtRepayPicker({ requestedPaise, candidates: matchRes.candidates });
        const msg = "Which person did you pay back?";
        void speakAuto(msg, spoken);
        return;
      }
    }

    // Lending, borrowing, paying back, savings, wishes and bills are never ordinary income or spending:
    // they become their own reviewable actions. Own-account transfers are explained and not saved.
    let candidates = res.candidates && res.candidates.length > 0 ? res.candidates : res.candidate ? [res.candidate] : [];
    let txList = Array.isArray(dto.transactions) && dto.transactions.length > 0 ? dto.transactions : dto.transaction ? [dto.transaction] : [];
    const actions: VoiceAction[] = [];
    if (said) {
      const found = detectVoiceActions(said, todayLocalISO(), { hasActiveGoal: false, activeGoalId: null, activeGoalTitle: null });
      if (found.actions.some((a) => a.kind === "saving")) {
        // Savings go into the wish already running; with none, the person is asked what it is for.
        const goals = await listWishGoals().catch(() => []);
        // Plain savings go to the wish, not the slow-week pot (that has its own "keep for slow week").
        // "put 200 in my phone wish": the wish whose name is said comes first.
        const saidLower = said.toLowerCase();
        const named = goals.find(
          (g) => g.status === "active" && g.title.toLowerCase().split(/\s+/).some((w) => w.length >= 3 && saidLower.includes(w))
        );
        const active =
          named ??
          goals.find((g) => g.status === "active" && g.category !== "lean_week") ??
          goals.find((g) => g.status === "active") ??
          null;
        for (const a of found.actions) {
          if (a.kind === "saving" && active) {
            a.goalId = active.id;
            a.goalTitle = active.title;
          }
        }
      }
      actions.push(...found.actions);
      // "I took a bike on EMI, 80,000 at 12%…" is one loan: FLOVA asks what is missing (who, how many
      // kisht, the kisht, next date) one question at a time, then "yes" saves. It is never also spending.
      if (found.actions.some((a) => a.kind === "loan")) {
        candidates = [];
        txList = [];
      }
      if (found.usedAmounts.length > 0) {
        const used = [...found.usedAmounts];
        const keepIdx: number[] = [];
        const count = Math.max(candidates.length, txList.length);
        for (let i = 0; i < count; i++) {
          const c = candidates[i];
          const amt = c ? c.amountPaise ?? c.amount_paise ?? null : null;
          const hit = amt !== null ? used.indexOf(amt) : -1;
          if (hit >= 0) used.splice(hit, 1);
          else keepIdx.push(i);
        }
        candidates = candidates.filter((_, i) => keepIdx.includes(i));
        txList = txList.filter((_, i) => keepIdx.includes(i));
      }
      // The online helper sometimes adds an amount nobody said ("upcoming electricity bill" came back as
      // ₹800). Keep only entries whose amount is really in the sentence; the rest is asked, never guessed.
      const spokenAmounts = amountsSaid(said);
      if (spokenAmounts.size > 0 || actions.length > 0) {
        const keep: number[] = [];
        const count = Math.max(candidates.length, txList.length);
        for (let i = 0; i < count; i++) {
          const c = candidates[i];
          const p = c ? c.amountPaise ?? c.amount_paise ?? null : null;
          // With a feature action (wish, bill, udhaar…) an entry with no amount is the same thing said
          // again ("buy a phone" → wish, not a ₹0 "Phone" spend), so it goes.
          if (p === null ? actions.length === 0 : spokenAmounts.has(p)) keep.push(i);
        }
        candidates = candidates.filter((_, i) => keep.includes(i));
        txList = txList.filter((_, i) => keep.includes(i));
      }
      // "ATM se 500 nikale": own money moved between cash and bank. Never income or spending; it is
      // confirmed in the sheet and saved as a move, so cash and bank stay right without a recount.
      const transfers = detectMoneyMovements(said).filter((m) => m.kind === "transfer");
      if (transfers.length > 0) {
        const kept = stripMovementSuggestions(candidates, txList, transfers);
        candidates = kept.candidates;
        txList = kept.transactions;
        for (const m of transfers) {
          let amountPaise: number | null = null;
          try {
            amountPaise = m.amount ? toPaise(m.amount) : null;
          } catch {
            amountPaise = null;
          }
          const dir = readTransferDirection(m.clause);
          actions.push({ kind: "transfer", id: crypto.randomUUID(), from: dir?.from ?? null, to: dir?.to ?? null, amountPaise, heard: m.clause });
        }
      }
    }
    if (intent === "expected_payout" && dto.expected_payout && !actions.some((x) => x.kind === "payout")) {
      const ep = dto.expected_payout;
      let amt: number | null = null;
      try {
        amt = ep.expected_amount ? toPaise(rupeeStringToInput(ep.expected_amount)) : null;
      } catch {
        amt = null;
      }
      actions.push({ kind: "payout", id: crypto.randomUUID(), amountPaise: amt, source: ep.source || "", expectedDate: ep.expected_date || null, payoutKind: ep.kind || undefined, heard: said });
    }
    if (intent === "balance_checkin" && dto.balance_checkin && !actions.some((x) => x.kind === "cash")) {
      const bc = dto.balance_checkin;
      const p = (v: string | null | undefined): number | null => {
        try {
          return v ? toPaise(rupeeStringToInput(v)) : null;
        } catch {
          return null;
        }
      };
      actions.push({ kind: "cash", id: crypto.randomUUID(), cashPaise: p(bc.cash_amount), bankPaise: p(bc.bank_amount), notMinePaise: p(bc.not_mine_amount) ?? 0, heard: said });
    }

    // Any action, or a sheet already open: everything goes into one sheet together.
    if (actions.length > 0 || (batchRef.current && candidates.length > 0)) {
      const items = fillStatedDetails(
        candidates.map((c) => ({ ...c, id: c.id || c.candidate_id || crypto.randomUUID() })),
        said
      );
      const review: ReviewState = {
        origin: "voice",
        candidateId: items[0]?.id,
        transcript: said,
        aiNote: `FLOVA heard: “${said}”. Check it before saving.`,
        batchCandidates: items,
        draft: {
          type: items[0]?.type ?? "expense",
          amount: items[0] ? paiseToInput(items[0].amountPaise ?? items[0].amount_paise ?? null) : "",
          category: items[0]?.category || "other",
          expenseType: ((items[0]?.expenseType ?? items[0]?.expense_type ?? "") || "") as ExpenseType | "",
          ownership: items[0]?.ownership ?? "mine",
          date: items[0]?.date || todayLocalISO(),
          note: items[0]?.description || "",
        },
      };
      openOrMergeBatch(items, actions, review, said, spoken);
      return;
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
          aiNote: `FLOVA extracted ${candidates.length} transactions from: “${said}”. Review candidates together or one by one.`,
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
        const items = fillStatedDetails(
          candidates.map((c) => ({ ...c, id: c.id || c.candidate_id || crypto.randomUUID() })),
          said
        );
        openOrMergeBatch(items, [], state, said, spoken);
        return;
      }

      // When the bill is already in Bills, the sheet asks "Is this your rent bill?" and marks it paid;
      // the "set up the next one" offer is only for a bill FLOVA does not know yet.
      const knownBill = candidates[0]
        ? findOpenBillForPayment({ ...candidates[0], type: candidates[0].type ?? txList[0]?.type }, said, rawInput?.commitments, todayLocalISO())
        : null;
      const paidBill = said && !knownBill ? detectPaidRepeatingBill(said, todayLocalISO()) : null;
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

      // An amount the person did not say is never used: "I spent all the udhaar money" has no number,
      // so FLOVA asks "how much?" instead of taking one from an earlier sentence (phone test: ₹2,000).
      const heardPaise = amountsSaid(said);
      const saidIt = (p: number | null | undefined) => !said.trim() || (p !== null && p !== undefined && heardPaise.has(p));
      const c0 = candidates[0] ?? null;
      const c = c0 && !saidIt(c0.amountPaise ?? c0.amount_paise) ? { ...c0, amountPaise: null, amount_paise: null } : c0;
      const tx0 = txList[0] ?? null;
      const txPaise = (() => {
        try {
          return tx0?.amount ? toPaise(String(tx0.amount)) : null;
        } catch {
          return null;
        }
      })();
      const tx = tx0 && !saidIt(txPaise) ? { ...tx0, amount: null } : tx0;
      const type = c?.type ?? tx?.type ?? "expense";

      // One spoken entry uses the same sheet as a list: it asks what is missing (what it was for, home or
      // work, earned or given, cash or UPI), one question at a time, before "Is this right?".
      if (c && !paidBill && (c.amountPaise ?? c.amount_paise)) {
        const [item] = fillStatedDetails(
          [{ ...c, type, description: c.description || tx?.description, id: c.id || c.candidate_id || crypto.randomUUID() }],
          said
        );
        const singleReview: ReviewState = {
            origin: "voice",
            candidateId: item.id,
            transcript: said,
            aiNote: `FLOVA heard: “${said}”. Check it before saving.`,
            draft: {
              type,
              amount: paiseToInput(c.amountPaise ?? c.amount_paise ?? null),
              category: c.category || "other",
              expenseType: ((c.expenseType ?? c.expense_type ?? "") || "") as ExpenseType | "",
              ownership: c.ownership ?? "mine",
              date: c.date || todayLocalISO(),
              note: tx?.description || c.description || "",
            },
          };
        openOrMergeBatch([item], [], singleReview, said, spoken);
        return;
      }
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
        void speakAndListen(prompt, spoken);
      } else if (!moveDraftToSheet(staged, said, spoken)) {
        const { kind, amount } = draftSummary(draft);
        const l = messageLang(said);
        setStatusNotice(aiNote);
        void speakAndListen(confirmOrDiscardLine(l, kind, amount), spoken, l);
      }
      return;
    }
    if ((intent === "financial_query" || intent === "query") && (dto.financial_query || dto.query)) {
      const fq = (dto.financial_query || dto.query)!;
      if ((fq.query_type as string) === "slow_week_status") {
        const resTool = executeFinancialTool("get_slow_week_status", {}, {
          userId,
          snapshot: intel,
          runwayInput: rawInput,
          transactions: stability.transactions,
          wishGoals,
          peerDebts: stability.peerDebts,
          debtSettlements: stability.debtSettlements,
          groupSplits: stability.groupSplits,
          loans: stability.loans,
        });
        const ans =
          resTool.ok && resTool.status !== "unavailable"
            ? formatSlowWeekAnswer(resTool.data as SlowWeekStatusToolData, lang === "hi" ? "hi" : "en")
            : "Slow-week status is unavailable right now. Complete a check-in first.";
        const resolved: QueryResolutionResult = {
          queryType: "slow_week_status",
          status: resTool.ok && resTool.status !== "unavailable" ? "CONFIRMED" : "INSUFFICIENT_INFORMATION",
          answer: ans,
          details: [],
        };
        let nextSess = appendTurn({ ...getAssistantSession(userId, lang), pendingClarification: null }, { role: "user", text: said, intent: "financial_query", queryType: resolved.queryType });
        nextSess = appendTurn(nextSess, { role: "assistant", text: resolved.answer, intent: "financial_query", queryType: resolved.queryType });
        updateSession(nextSess);
        setAnswer({ q: said, r: resolved });
        void speakAnswer(resolved.answer, spoken);
        return;
      }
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
      const deterministic = unified ? null : resolveFinancialQuery(fq, rawInput, runway, intel, userId, {
            transactions: stability.transactions,
            wishGoals,
            peerDebts: stability.peerDebts,
            debtSettlements: stability.debtSettlements,
            groupSplits: stability.groupSplits,
            loans: stability.loans,
            lang,
          });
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
    if (said && !isRecordStatement(said) && isFollowUp(said) && recentExchanges(getAssistantSession(userId, lang).turns, Date.now()).length > 0) {
      await answerWithAgents(said, spoken, seq);
      return;
    }
    // Not a record and not a known question type: let the agents try to answer it.
    if (said && !isRecordStatement(said)) {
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
    if (listeningRef.current || !aliveRef.current) return false;
    // A new line replaces whatever is playing (the greeting must not swallow the first question).
    if (speaking) ttsRef.current?.stop();
    setSpeaking(true);
    setSpeakingWhat(what);
    spokenRef.current = rememberSpoken(spokenRef.current, txt);
    // Answers and the greeting get the paid voice; FLOVA's own questions and prompts use the free one.
    const res = await ttsRef.current!.speak(txt, language ?? lang, what === "other" ? "prompt" : "answer");
    lastSpeechEndedAtRef.current = Date.now();
    setSpeaking(false);
    setSpeakingWhat(null);
    if (!res.played && !res.interrupted && res.error) {
      setStatusNotice(res.error);
    }
    return Boolean(res.played && !res.interrupted);
  }

  /** Listen buttons: a second tap while FLOVA talks stops it. */
  function toggleSpeak(txt: string, what: "greeting" | "answer") {
    if (speaking) {
      ttsRef.current?.stop();
      setSpeaking(false);
      setSpeakingWhat(null);
      return;
    }
    void speakText(txt, undefined, what);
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

  const langLabel = LANGS.find((l) => l.value === lang)?.label ?? "Auto";
  const pending =
    sessionState.pending_action && sessionState.confirmation_status === "awaiting_confirmation"
      ? sessionState.pending_action
      : null;

  return (
    <div
      className="relative min-h-[calc(100dvh-124px-var(--sab))] md:min-h-0"
      onFocusCapture={(e) => {
        const t = e.target as HTMLElement;
        if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") {
          typingRef.current = true;
          if (listeningRef.current) speech.reset();
        }
      }}
      onBlurCapture={(e) => {
        const t = e.target as HTMLElement;
        if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") typingRef.current = false;
      }}
    >
      {/* Full-screen peacock background (phone). On wide screens the panel keeps its own rounded card. */}
      <div
        aria-hidden="true"
        className="md:hidden fixed inset-0 bg-[radial-gradient(120%_70%_at_50%_0%,#0E6E5D_0%,#08483D_60%,#063A31_100%)]"
      />
      <div className="relative px-4 pt-[var(--sat)] pb-4 space-y-3.5 md:pt-6">
      <header className="min-h-[64px] py-2 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[22px] leading-[1.2] font-bold text-white md:text-ink truncate">Speak</h1>
          <p className="text-[13px] text-white/75 md:text-ink-muted truncate">Any language. You check first.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowLangs((v) => !v)}
          aria-expanded={showLangs}
          aria-label={`Language: ${langLabel}`}
          className="min-h-[44px] shrink-0 px-3.5 rounded-full bg-white/15 md:bg-white md:border-[1.5px] md:border-line text-[14px] font-semibold text-white md:text-ink inline-flex items-center gap-1.5"
        >
          {langLabel} <span aria-hidden="true">▾</span>
        </button>
      </header>

      {showLangs ? (
        <div className="bg-white border-[1.5px] border-line rounded-[20px] p-2 grid grid-cols-3 gap-1.5 animate-fadeUp" aria-label="Language">
          {LANGS.map((l) => (
            <button
              key={l.value}
              type="button"
              onClick={() => {
                chooseLang(l.value);
                setShowLangs(false);
              }}
              className={cx(
                "min-h-[44px] rounded-[14px] px-2 text-[15px] font-semibold",
                lang === l.value ? "bg-brand-700 text-white" : "text-ink hover:bg-brand-50"
              )}
            >
              {l.label}
            </button>
          ))}
          <button
            type="button"
            role="switch"
            aria-checked={keepListening}
            onClick={() => {
              const next = !keepListening;
              setKeepListening(next);
              saveKeepListening(next);
            }}
            className="col-span-3 mt-1 min-h-[48px] rounded-[14px] px-3 flex items-center justify-between text-[15px] font-semibold text-ink bg-canvas"
          >
            <span>Keep listening after I speak</span>
            <span className={cx("w-11 h-6 rounded-full p-0.5 transition-colors", keepListening ? "bg-brand-700" : "bg-line")}>
              <span className={cx("block w-5 h-5 rounded-full bg-white transition-transform", keepListening ? "translate-x-5" : "")} />
            </span>
          </button>
        </div>
      ) : null}

      <div
        className="grid grid-cols-2 gap-1.5 rounded-[22px] border-2 border-white/30 bg-black/20 md:bg-[#F5EEE0] md:border-line p-1.5"
        role="tablist"
        aria-label="Voice or type"
      >
        {(["voice", "type"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              // Switching tabs stops what FLOVA is saying; the next question is said fresh.
              ttsRef.current?.stop();
              setSpeaking(false);
              setSpeakingWhat(null);
              if (m === "type") {
                // Typing: close the mic straight away and drop anything half-heard.
                if (listeningRef.current) speech.reset();
                if (recorder.status === "recording") recorder.resetRecording();
              } else if (listening) toggleMic();
              modeRef.current = m;
              setMode(m);
            }}
            className={cx(
              "min-h-[52px] rounded-[16px] text-[17px] font-bold inline-flex items-center justify-center gap-2 transition-colors",
              mode === m
                ? "bg-haldi-500 text-[#3B2A06] shadow-[0_4px_12px_rgba(0,0,0,0.25)]"
                : "text-white md:text-ink-muted"
            )}
          >
            {m === "voice" ? <IconMic size={20} /> : <IconKeyboard size={20} />}
            {m === "voice" ? "Speak" : "Type"}
          </button>
        ))}
      </div>

      {mode === "voice" ? (
        <div className="relative flex flex-col items-center text-center text-white pt-2 pb-4 md:rounded-[28px] md:px-5 md:pt-5 md:pb-6 md:bg-[radial-gradient(120%_70%_at_50%_0%,#0E6E5D_0%,#08483D_60%,#063A31_100%)]">
          {advisorGreeting && !listening && !busy ? (
            <div className="w-full flex items-start gap-3 rounded-[18px] bg-white/10 px-4 py-3 text-left">
              <p className="flex-1 text-[15px] leading-[1.4] text-white/95">{advisorGreeting}</p>
              <button
                type="button"
                onClick={() => toggleSpeak(advisorGreeting, "greeting")}
                className="w-11 h-11 shrink-0 rounded-full bg-haldi-500 text-[#3B2A06] flex items-center justify-center"
                aria-label={speaking && speakingWhat === "greeting" ? "Stop greeting" : "Listen to greeting"}
              >
                {speaking && speakingWhat === "greeting" ? <IconStop size={18} /> : <IconVolume size={20} />}
              </button>
            </div>
          ) : null}

          <div className="relative w-[min(210px,25dvh)] h-[min(210px,25dvh)] mt-[min(24px,2.5dvh)] flex items-center justify-center">
            {listening ? (
              <>
                <span className="absolute inset-6 rounded-full bg-haldi-500/45 animate-pulseRing motion-reduce:animate-none" />
                <span className="absolute inset-6 rounded-full bg-haldi-500/35 animate-pulseRing motion-reduce:animate-none [animation-delay:700ms]" />
              </>
            ) : (
              <span className="absolute inset-4 rounded-full bg-haldi-500/15" />
            )}
            <button
              type="button"
              disabled={busy || !canRecord}
              onClick={toggleMic}
              aria-label={listening ? "Stop" : "Start speaking"}
              className="relative w-[min(150px,18dvh)] h-[min(150px,18dvh)] rounded-full flex items-center justify-center bg-haldi-500 text-[#3B2A06] shadow-[0_14px_40px_rgba(0,0,0,0.3)] transition-transform active:scale-95 disabled:opacity-60"
            >
              {listening ? <IconStop size={48} /> : <IconMic size={60} />}
            </button>
          </div>

          <div className="min-h-[min(96px,11dvh)] mt-[min(20px,2dvh)] w-full flex flex-col items-center justify-center">
            {busy ? (
              <p className="text-[17px] font-semibold text-white inline-flex items-center gap-2">
                <IconSparkle size={18} className="animate-spin [animation-duration:2s]" /> Understanding…
              </p>
            ) : listening ? (
              <>
                <p className="font-display text-[24px] font-bold text-white">
                  Bolo, main sun raha hoon {secs > 0 ? `· 0:${String(secs).padStart(2, "0")}` : ""}
                </p>
                {liveText ? (
                  <p className="mt-3 w-full rounded-[18px] bg-white/10 px-4 py-3 text-left text-[18px] text-white leading-6 break-words">“{liveText}”</p>
                ) : (
                  <div className="mt-3 flex items-center gap-[5px] h-9" aria-hidden="true">
                    {Array.from({ length: 13 }).map((_, i) => (
                      <span key={i} className="w-[6px] h-full rounded-full bg-white/85 animate-wave motion-reduce:animate-none origin-center" style={{ animationDelay: `${(i * 70) % 700}ms` }} />
                    ))}
                  </div>
                )}
                <p className="mt-3 text-[14px] text-white/75">Tap the mic when you finish</p>
              </>
            ) : (
              <>
                <p className="font-display text-[24px] font-bold text-white">{canRecord ? "Tap and speak" : "Voice isn't supported here. Use Type."}</p>
                {canRecord ? (
                  <p className="mt-1 text-[14px] text-white/75">“{examples[0]}” · “{examples[1] ?? examples[0]}”</p>
                ) : null}
              </>
            )}
          </div>

          {!listening && !busy && canRecord ? (
            <button
              type="button"
              onClick={startDayStory}
              className="mt-3 min-h-[44px] rounded-full border-[1.5px] border-white/35 px-5 text-[15px] font-semibold text-white"
            >
              Tell me your whole day
            </button>
          ) : null}
          {dayMode && listening ? (
            <p className="mt-3 text-[14px] text-white/80">Say everything you earned and spent today. Pause when you are done.</p>
          ) : null}

          {micError ? (
            <div className="mt-3 flex flex-col items-center gap-1">
              <p className="text-[13px] text-haldi-100">{micError}</p>
              <button type="button" onClick={() => setMode("type")} className="min-h-[44px] text-[14px] font-semibold text-haldi-500 underline">
                Switch to Type
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="bg-white border-[1.5px] border-line rounded-[24px] p-4 space-y-3">
          <label htmlFor="voice-text" className="block text-[15px] font-semibold text-ink">
            Type what happened, in any language
          </label>
          <textarea
            id="voice-text"
            rows={3}
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            placeholder={examples[1] ?? "e.g. Spent 150 on food"}
            className="w-full rounded-[16px] border-[1.5px] border-line bg-canvas p-3.5 text-[16px] outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100 resize-none"
          />
          <Button onClick={() => text.trim() && run({ text: text.trim() })} loading={busy} disabled={!text.trim()} icon={<IconSparkle size={18} />}>
            Understand
          </Button>
        </div>
      )}

      {aiOffline && !error ? (
        <Notice tone="warn" title="Using basic matching">
          {aiOfflineWhy ?? "FLOVA AI could not be reached."} Simple phrases with an amount still work.
        </Notice>
      ) : null}
      {error ? <Notice tone="danger" title="Couldn't process that">{error}</Notice> : null}
      {movementNotice ? (
        <Notice
          tone="warn"
          title="Moved between your own money"
          action={
            movementNotice.people ? (
              <Link
                to="/people"
                className="inline-flex min-h-[44px] items-center rounded-full bg-white border border-haldi-300 px-3.5 text-xs font-semibold text-haldi-950"
              >
                Open Udhaar →
              </Link>
            ) : undefined
          }
        >
          {movementNotice.text}
        </Notice>
      ) : null}
      {statusNotice ? <Notice tone="info" title="FLOVA">{statusNotice}</Notice> : null}
      {slowWeekOffer ? (
        <div
          data-testid="voice-slow-week-confirm"
          className="rounded-[22px] bg-brand-50 border-[1.5px] border-brand-200 px-4 py-3.5 space-y-3"
        >
          <p className="text-[14px] font-semibold text-ink leading-snug">
            {slowWeekOffer.cappedFromPaise !== null
              ? slowWeekOffer.action === "keep"
                ? `Capped at your safe-to-spend (${formatINR(slowWeekOffer.amountPaise)}). Keep ${formatINR(slowWeekOffer.amountPaise)} for a slow week?`
                : `Capped at your slow-week money (${formatINR(slowWeekOffer.amountPaise)}). Use ${formatINR(slowWeekOffer.amountPaise)} from slow-week money?`
              : slowWeekOffer.action === "keep"
                ? `Keep ${formatINR(slowWeekOffer.amountPaise)} for a slow week?`
                : `Use ${formatINR(slowWeekOffer.amountPaise)} from slow-week money?`}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={slowWeekSaving}
              onClick={async () => {
                if (slowWeekSaving) return;
                setSlowWeekSaving(true);
                try {
                  const pot = findSlowWeekPot(wishGoals);
                  if (slowWeekOffer.action === "keep") {
                    const targetPaise = (usualDailyCostPaise(rawInput?.profile) ?? 0) * 7;
                    await keepForSlowWeek({
                      amountPaise: slowWeekOffer.amountPaise,
                      leanWeekGoal: pot,
                      targetPaise,
                      note: "Kept by voice",
                    });
                    setStatusNotice(`Kept ${formatINR(slowWeekOffer.amountPaise)} in Slow-week money.`);
                  } else if (pot) {
                    await useFromSlowWeek({
                      amountPaise: slowWeekOffer.amountPaise,
                      leanWeekGoal: pot,
                      note: "Used by voice",
                    });
                    setStatusNotice(`Used ${formatINR(slowWeekOffer.amountPaise)} from Slow-week money.`);
                  }
                  setSlowWeekOffer(null);
                  bump();
                  await reloadIntel();
                  void refreshReminders();
                } catch (err) {
                  setStatusNotice(err instanceof Error ? err.message : "Could not update Slow-week money.");
                } finally {
                  setSlowWeekSaving(false);
                }
              }}
              className="flex-1 min-h-[44px] rounded-xl bg-brand-700 px-4 py-2 text-[14px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
            >
              {slowWeekOffer.action === "keep" ? "Keep" : "Use"}
            </button>
            <button
              type="button"
              disabled={slowWeekSaving}
              onClick={() => setSlowWeekOffer(null)}
              className="min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-[14px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {debtRepayPicker ? (
        <div
          data-testid="voice-debt-repay-picker"
          className="rounded-[22px] bg-haldi-50 border-[1.5px] border-haldi-200 px-4 py-3.5 space-y-2.5"
        >
          <p className="text-[14px] font-semibold text-ink">Who did you pay back?</p>
          <div className="space-y-2">
            {debtRepayPicker.candidates.map((c) => (
              <button
                key={c.debt.id}
                type="button"
                onClick={() => {
                  const offer = prepareDebtRepaymentOffer(debtRepayPicker.requestedPaise, c.debt, c.personName);
                  setDebtRepayPicker(null);
                  setDebtRepayOffer(offer);
                }}
                className="w-full min-h-[44px] flex items-center justify-between rounded-xl border border-line bg-surface px-3.5 py-2 text-left text-[13.5px] font-semibold text-ink active:scale-[0.98]"
              >
                <span>{c.personName}</span>
                <span className="text-ink-muted">Owe {formatINR(c.debt.remaining_amount_paise)}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setDebtRepayPicker(null)}
            className="w-full min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-[13.5px] font-semibold text-ink-muted"
          >
            Cancel
          </button>
        </div>
      ) : null}
      {debtRepayOffer ? (
        <div
          data-testid="voice-debt-repay-confirm"
          className="rounded-[22px] bg-haldi-50 border-[1.5px] border-haldi-200 px-4 py-3.5 space-y-3"
        >
          <p className="text-[14px] font-semibold text-ink leading-snug">
            {debtRepayOffer.cappedFromPaise !== null
              ? `Capped at what you owe ${debtRepayOffer.personName} (${formatINR(debtRepayOffer.amountPaise)}). `
              : ""}
            {`Record ${formatINR(debtRepayOffer.amountPaise)} paid back to ${debtRepayOffer.personName}? Only after you've paid.`}
          </p>
          <div>
            <p className="text-[13.5px] text-ink-muted mb-1.5">Paid in cash, or from your bank / UPI?</p>
            <div className="grid grid-cols-2 gap-2">
              {(["cash", "bank"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={debtRepayOffer.method === m}
                  onClick={() => setDebtRepayOffer({ ...debtRepayOffer, method: m })}
                  className={cx(
                    "min-h-[44px] rounded-xl border-2 px-3 text-[14px] font-bold active:scale-[0.98]",
                    debtRepayOffer.method === m ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-white text-ink"
                  )}
                >
                  {m === "cash" ? "Cash" : "Bank / UPI"}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={debtRepaySaving || !debtRepayOffer.method}
              onClick={async () => {
                if (debtRepaySaving) return;
                setDebtRepaySaving(true);
                try {
                  await confirmDebtRepayment(debtRepayOffer);
                  setStatusNotice(`Recorded ${formatINR(debtRepayOffer.amountPaise)} paid back to ${debtRepayOffer.personName}.`);
                  setDebtRepayOffer(null);
                  bump();
                  await reloadIntel();
                  void refreshReminders();
                } catch (err) {
                  setStatusNotice(err instanceof Error ? err.message : "Could not record repayment.");
                } finally {
                  setDebtRepaySaving(false);
                }
              }}
              className="flex-1 min-h-[44px] rounded-xl bg-brand-700 px-4 py-2 text-[14px] font-bold text-white active:scale-[0.98] disabled:opacity-60"
            >
              Record
            </button>
            <button
              type="button"
              disabled={debtRepaySaving}
              onClick={() => setDebtRepayOffer(null)}
              className="min-h-[44px] rounded-xl border border-line bg-surface px-4 py-2 text-[14px] font-semibold text-ink-muted active:scale-[0.98] disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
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
                className="inline-flex min-h-[44px] items-center rounded-full bg-white border border-haldi-300 px-3.5 text-xs font-semibold text-haldi-950"
              >
                Review &amp; edit →
              </Link>
            ) : undefined
          }
        >
          {unclear}
        </Notice>
      ) : null}

      {answer ? (
        <div className="bg-white border-[1.5px] border-line rounded-[24px] p-4 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              {answer.q ? <p className="text-[13px] text-ink-muted">You asked: “{answer.q}”</p> : null}
              <p className="text-[17px] font-semibold text-ink leading-snug mt-0.5">{answer.r.answer}</p>
            </div>
            <button
              type="button"
              onClick={() => toggleSpeak(`${answer.r.answer}. ${answer.r.details.join(". ")}`, "answer")}
              className="w-11 h-11 shrink-0 rounded-full bg-haldi-50 text-haldi-900 flex items-center justify-center"
              aria-label={speaking && speakingWhat === "answer" ? "Stop speaking" : "Listen to answer"}
            >
              {speaking && speakingWhat === "answer" ? <IconStop size={18} /> : <IconVolume size={20} />}
            </button>
          </div>
          {answer.r.details.length ? (
            <ul className="text-[14px] text-ink-soft list-disc pl-5 space-y-0.5">
              {answer.r.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {answer?.r.allocationResult ? (
        <MoneyAllocationCard
          allocation={answer.r.allocationResult}
          title="Allocation breakdown"
        />
      ) : null}

      {/* Review sheet: rises from the bottom over ~75% of the screen, for one entry or several.
          Nothing is saved without "Yes" (tap or voice). The mic stays inside the sheet so you can answer by voice. */}
      {pending || batch ? (
        <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="Is this right?">
          <div className="absolute inset-0 bg-[#063A31]/60 animate-fadeIn" aria-hidden="true" />
          <div className="relative mx-auto w-full max-w-[480px] h-[75dvh] bg-canvas rounded-t-[32px] shadow-[0_-12px_40px_rgba(0,0,0,0.25)] animate-sheetUp flex flex-col pb-[var(--sab)]">
            <div className="flex justify-center pt-3" aria-hidden="true">
              <span className="w-12 h-1.5 rounded-full bg-line" />
            </div>
            <div className="flex-1 overflow-y-auto px-5 pt-3 pb-2 flex flex-col">
              <div className="flex items-center gap-3">
                <div className="flex-1 flex flex-col">
                  <span className="font-display text-[24px] font-bold text-ink leading-tight">Is this right?</span>
                  <span className="text-[14px] text-ink-muted">
                    {batch ? (batch.items.length + batch.actions.length === 1 ? "1 entry" : `${batch.items.length + batch.actions.length} entries`) : "Check before saving"}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busy || !canRecord}
                  onClick={toggleMic}
                  aria-label={listening ? "Stop listening" : "Answer by voice"}
                  className="relative w-14 h-14 shrink-0 rounded-full bg-brand-700 text-white flex items-center justify-center shadow-fab disabled:opacity-60"
                >
                  {listening ? (
                    <span className="absolute inset-0 rounded-full bg-brand-500/50 animate-pulseRing motion-reduce:animate-none" aria-hidden="true" />
                  ) : null}
                  {listening ? <IconStop size={22} /> : <IconMic size={26} />}
                </button>
              </div>

              {listening && liveText ? (
                <p className="mt-3 rounded-[16px] bg-brand-50 px-4 py-2.5 text-[16px] text-brand-800">“{liveText}”</p>
              ) : null}
              {error ? <p className="mt-3 rounded-[16px] bg-terra-50 px-4 py-2.5 text-[14px] text-terra-800">{error}</p> : null}

              {pending ? (
                <div className="mt-4 bg-white border-[1.5px] border-line rounded-[26px] p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cx(
                        "rounded-full px-3 py-1 text-[15px] font-bold inline-flex items-center gap-1",
                        pending.draft.type === "income" ? "bg-brand-50 text-brand-800" : "bg-terra-50 text-terra-800"
                      )}
                    >
                      {pending.draft.type === "income" ? "↓ Money in" : "↑ Money out"}
                    </span>
                    <span className="text-[14px] text-ink-muted">
                      {pending.draft.date === todayLocalISO() ? "Today" : formatDay(pending.draft.date)}
                    </span>
                  </div>
                  <p
                    className={cx(
                      "font-display tabular-nums text-[52px] font-extrabold leading-none",
                      pending.draft.type === "income" ? "text-brand-800" : "text-terra-600"
                    )}
                  >
                    ₹{pending.draft.amount}
                  </p>
                  <p className="border-t-[1.5px] border-dashed border-line pt-3.5 text-[16px] font-semibold text-ink">
                    {categoryLabel(pending.draft.category || "other")}
                    {pending.draft.type === "expense" && pending.draft.expenseType ? ` · ${pending.draft.expenseType === "work" ? "Work" : "Home"}` : ""}
                  </p>
                </div>
              ) : batch ? (
                <div className="mt-4 space-y-2.5">
                  {batch.asking ? (() => {
                    const ask = batch.asking;
                    const c = batch.items[ask.index];
                    const amt = c.amountPaise ?? c.amount_paise ?? 0;
                    if (ask.field === "funds") {
                      const s = fundsShortFor(batch.items, ask.index, knownMoney(), batch.actions);
                      return (
                        <div className="rounded-[22px] bg-haldi-100 border-[1.5px] border-haldi-300 p-4 space-y-3">
                          <p className="font-display text-[20px] font-bold leading-snug text-ink">
                            {s ? fundsQuestion(s, "en") : `Where did ${formatINR(amt)} come from?`}
                          </p>
                          <div className="grid grid-cols-1 gap-2.5">
                            {(s ? fundsChoices(s) : [{ value: "had_more" as const, label: "I had the money" }]).map((q) => (
                              <button
                                key={q.value}
                                type="button"
                                onClick={() => answerFunds(q.value, false, messageLang(""))}
                                className="min-h-[56px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[17px] font-bold active:scale-[0.98]"
                              >
                                {q.label}
                              </button>
                            ))}
                          </div>
                          <p className="text-[13px] text-ink-muted">Nothing is saved until you answer. Tap an answer or say it.</p>
                        </div>
                      );
                    }
                    return (
                      <div className="rounded-[22px] bg-haldi-100 border-[1.5px] border-haldi-300 p-4 space-y-3">
                        <p className="font-display text-[20px] font-bold leading-snug text-ink">
                          {ask.field === "category"
                            ? `What did you spend ${formatINR(amt)} on?`
                            : ask.field === "paymentMethod" || ask.field === "inflowCategory" || ask.field === "bill"
                              ? batchAskLine(
                                  "en",
                                  ask.field,
                                  amt,
                                  ask.field === "bill" && c.billMatch ? c.billMatch.title.toLowerCase() : batchItemLabel(c),
                                  c.type === "income"
                                )
                              : `${formatINR(amt)} on ${batchItemLabel(c)}: home or work?`}
                        </p>
                        {ask.field === "bill" ? (
                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              onClick={() => answerBatch({ billConfirmed: true }, false, messageLang(""))}
                              className="min-h-[60px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[17px] font-bold active:scale-[0.98]"
                            >
                              Yes, mark it paid
                            </button>
                            <button
                              type="button"
                              onClick={() => answerBatch({ billConfirmed: false }, false, messageLang(""))}
                              className="min-h-[60px] rounded-[18px] bg-white border-2 border-line text-ink font-display text-[17px] font-bold active:scale-[0.98]"
                            >
                              No, something else
                            </button>
                          </div>
                        ) : ask.field === "paymentMethod" ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-3 gap-2.5">
                              {(["cash", "upi", "bank"] as const).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => answerBatch({ paymentMethod: m, payment_method: m }, false, messageLang(""))}
                                  className="min-h-[60px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[19px] font-bold active:scale-[0.98]"
                                >
                                  {m === "cash" ? "Cash" : m === "upi" ? "UPI" : "Bank"}
                                </button>
                              ))}
                            </div>
                            {countMissingPaymentMethod(batch.items) > 1 ? (
                              <div className="flex flex-wrap gap-2">
                                {(["cash", "upi"] as const).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => answerBatch({ paymentMethod: m, payment_method: m }, false, messageLang(""), true)}
                                    className="min-h-[46px] rounded-full bg-white border-[1.5px] border-line px-4 text-[16px] font-semibold text-ink active:scale-[0.98]"
                                  >
                                    {m === "cash" ? "All by cash" : "All by UPI"}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : ask.field === "inflowCategory" ? (
                          <div className="flex flex-wrap gap-2">
                            {(
                              [
                                ["earned", "I earned it"],
                                ["family_support", "Family gave it"],
                                ["pocket_money", "Pocket money"],
                                ["gift", "Gift"],
                              ] as const
                            ).map(([v, label]) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() => answerBatch({ inflowCategory: v, inflow_category: v }, false, messageLang(""))}
                                className="min-h-[46px] rounded-full bg-white border-[1.5px] border-line px-4 text-[16px] font-semibold text-ink active:scale-[0.98]"
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        ) : ask.field === "expenseType" ? (
                          <div className="grid grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              onClick={() => answerBatch({ expenseType: "living", expense_type: "living" }, false, messageLang(""))}
                              className="min-h-[60px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[19px] font-bold active:scale-[0.98]"
                            >
                              Home
                            </button>
                            <button
                              type="button"
                              onClick={() => answerBatch({ expenseType: "work", expense_type: "work" }, false, messageLang(""))}
                              className="min-h-[60px] rounded-[18px] bg-white border-2 border-terra-600 text-terra-700 font-display text-[19px] font-bold active:scale-[0.98]"
                            >
                              Work
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {QUICK_CATEGORIES.map((q) => (
                              <button
                                key={q.value}
                                type="button"
                                onClick={() => answerBatch({ category: q.value, description: q.label }, false, messageLang(""))}
                                className="min-h-[46px] rounded-full bg-white border-[1.5px] border-line px-4 text-[16px] font-semibold text-ink active:scale-[0.98]"
                              >
                                {q.label}
                              </button>
                            ))}
                          </div>
                        )}
                        <p className="text-[13px] text-ink-muted">Tap an answer or say it</p>
                      </div>
                    );
                  })() : null}
                  {!batch.asking && batch.actionAsk ? (() => {
                    const ask = batch.actionAsk;
                    const act = batch.actions[ask.index];
                    const quick = actionQuickAnswers(ask.field);
                    const freeText = actionTakesText(ask.field);
                    const numeric = ask.field === "amount" || ask.field === "goalTarget";
                    const submit = () => {
                      if (!actionReply.trim()) return;
                      if (answerAction(numeric && /^[\d.,\s]+$/.test(actionReply) ? `₹${actionReply}` : actionReply, false, messageLang(actionReply))) setActionReply("");
                      else setError("Please answer the question.");
                    };
                    return (
                      <div className="rounded-[22px] bg-haldi-100 border-[1.5px] border-haldi-300 p-4 space-y-3">
                        <p className="font-display text-[20px] font-bold leading-snug text-ink">{actionQuestion(act, ask.field)}</p>
                        {quick.length > 0 ? (
                          <div className={cx("grid gap-2.5", quick.length === 1 ? "grid-cols-1" : quick.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
                            {quick.map((q) => (
                              <button
                                key={q.value}
                                type="button"
                                onClick={() => {
                                  if (!answerAction(q.value, false, messageLang(""))) setError("Please answer the question.");
                                }}
                                className="min-h-[56px] rounded-[18px] bg-white border-2 border-brand-700 text-brand-800 font-display text-[17px] font-bold active:scale-[0.98]"
                              >
                                {q.label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        {freeText ? (
                          <form
                            className="flex gap-2"
                            onSubmit={(e) => {
                              e.preventDefault();
                              submit();
                            }}
                          >
                            <input
                              value={actionReply}
                              onChange={(e) => setActionReply(e.target.value)}
                              inputMode={numeric ? "decimal" : "text"}
                              placeholder={
                                numeric
                                  ? "Amount in ₹"
                                  : ask.field === "person"
                                    ? "Name"
                                    : ask.field === "source"
                                      ? "Like Swiggy or Ramesh"
                                      : ["dueDate", "wishDate", "payBackDate", "expectedDate"].includes(ask.field)
                                        ? "Like 15th, Friday or 2 months"
                                        : "Type here"
                              }
                              aria-label={actionQuestion(act, ask.field)}
                              className="flex-1 min-w-0 h-[52px] rounded-[16px] border-[1.5px] border-line bg-white px-4 text-[17px] text-ink outline-none focus:border-brand-700"
                            />
                            <button type="submit" className="h-[52px] px-5 rounded-[16px] bg-brand-700 text-white text-[16px] font-bold shrink-0">
                              OK
                            </button>
                          </form>
                        ) : null}
                        <p className="text-[13px] text-ink-muted">{freeText ? "Type it, or tap the mic and say it" : "Tap an answer or say it"}</p>
                      </div>
                    );
                  })() : null}
                  {batch.actions.length > 0 ? (
                    <div className="bg-white border-[1.5px] border-line rounded-[22px] overflow-hidden">
                      {batch.actions.map((a) => {
                        const d = describeAction(a);
                        return (
                          <div key={a.id} className="flex items-center gap-3 px-4 py-3 border-b border-[#F3EADA] last:border-b-0">
                            <span
                              className={cx(
                                "w-11 h-11 shrink-0 rounded-[14px] flex items-center justify-center",
                                d.tone === "in" ? "bg-brand-50 text-brand-800" : d.tone === "out" ? "bg-terra-50 text-terra-800" : "bg-indigo-50 text-indigo-700"
                              )}
                            >
                              {a.kind === "saving" || a.kind === "wish" ? <IconWish size={22} /> : a.kind === "bill" || a.kind === "loan" ? <IconCalendar size={22} /> : a.kind === "cash" ? <IconWallet size={22} /> : <IconUser size={22} />}
                            </span>
                            <div className="flex-1 min-w-0">
                              <p className="text-[16px] font-semibold text-ink truncate">{d.title}</p>
                              <p className="text-[13px] text-ink-muted truncate">{d.detail}</p>
                            </div>
                            <span className={cx("font-display tabular-nums text-[19px] font-extrabold", d.tone === "in" ? "text-brand-800" : d.tone === "out" ? "text-terra-600" : "text-ink")}>
                              {d.amountPaise ? formatINR(d.amountPaise) : "—"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                  {batch.items.length > 0 ? (
                  <div className="bg-white border-[1.5px] border-line rounded-[22px] overflow-hidden">
                    {batch.items.map((c) => {
                      const income = c.type === "income";
                      const amt = c.amountPaise ?? c.amount_paise ?? 0;
                      const problem = batchItemProblem(c);
                      return (
                        <div key={c.id} className="flex items-center gap-3 px-4 py-3 border-b border-[#F3EADA] last:border-b-0">
                          <span className={cx("w-11 h-11 shrink-0 rounded-[14px] flex items-center justify-center text-[18px] font-bold", income ? "bg-brand-50 text-brand-800" : "bg-terra-50 text-terra-800")}>
                            {income ? "↓" : "↑"}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-[16px] font-semibold text-ink truncate">{c.description || categoryLabel(c.category || "other")}</p>
                            <p className={cx("text-[13px]", problem ? "text-terra-700 font-semibold" : "text-ink-muted")}>
                              {problem ?? (income ? "Money in" : `Money out${(c.expenseType ?? c.expense_type) ? ` · ${(c.expenseType ?? c.expense_type) === "work" ? "Work" : "Home"}` : ""}`)}
                            </p>
                          </div>
                          <span className={cx("font-display tabular-nums text-[19px] font-extrabold", income ? "text-brand-800" : "text-terra-600")}>
                            {income ? "+" : "−"}{formatINR(amt)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  ) : null}
                  {batch.items.length > 0 && (() => {
                    const t = batchTotals(batch.items);
                    return (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="bg-brand-50 rounded-[18px] px-3.5 py-2.5">
                          <p className="text-[13px] font-semibold text-brand-800">↓ Money in</p>
                          <p className="font-display tabular-nums text-[22px] font-extrabold text-brand-800">{formatINR(t.inPaise)}</p>
                        </div>
                        <div className="bg-terra-50 rounded-[18px] px-3.5 py-2.5">
                          <p className="text-[13px] font-semibold text-terra-800">↑ Money out</p>
                          <p className="font-display tabular-nums text-[22px] font-extrabold text-terra-600">{formatINR(t.outPaise)}</p>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : null}

              <div className="flex-1 min-h-4" />
            </div>

            <div className="px-5 pt-2 pb-3 space-y-2.5">
              <Button
                disabled={busy || Boolean(batch?.asking) || Boolean(batch?.actionAsk)}
                loading={busy}
                className="w-full min-h-[64px] rounded-[20px] bg-haldi-500 hover:bg-haldi-600 text-[#3B2A06] font-display text-[22px] font-bold"
                onClick={async () => {
                  if (batch) {
                    const n = await saveBatch();
                    if (n) setStatusNotice(batchSavedLine(messageLang(""), n));
                    return;
                  }
                  setBusy(true);
                  setError(null);
                  const res = await applyConfirmTransition(sessionState, "Yes, save it.", confirmCandidateTransaction);
                  setBusy(false);
                  if (res.status === "confirmed") {
                    const amt = sessionState.pending_action?.draft.amount;
                    updateSession(res.state);
                    bump();
                    setStatusNotice(`Saved ₹${amt} transaction.`);
                  } else {
                    setError(res.error || "Could not save transaction.");
                  }
                }}
              >
                {batch ? (batch.items.length + batch.actions.length === 1 ? "✓ Yes, save" : `✓ Yes, save all ${batch.items.length + batch.actions.length}`) : "✓ Yes, save"}
              </Button>
              <div className={cx("grid gap-2.5", batch && batch.actions.length > 0 ? "grid-cols-1" : "grid-cols-2")}>
                {batch && batch.actions.length > 0 ? null : (
                <Link
                  to="/add"
                  state={
                    batch
                      ? ({ ...batch.review, batchCandidates: batch.items } satisfies ReviewState)
                      : pending
                        ? ({
                            origin: "voice",
                            candidateId: pending.candidateId,
                            draft: pending.draft,
                            aiNote: "Review and edit before saving.",
                          } satisfies ReviewState)
                        : undefined
                  }
                  onClick={() => {
                    if (batch) {
                      setPendingBatch(null);
                    }
                  }}
                  className="inline-flex min-h-[56px] items-center justify-center rounded-[18px] border-2 border-line bg-white px-3.5 text-[17px] font-semibold text-ink"
                >
                  Change
                </Link>
                )}
                <Button
                  variant="secondary"
                  disabled={busy}
                  className="min-h-[56px] rounded-[18px] border-2 border-line bg-white text-[17px] font-semibold text-ink"
                  onClick={() => {
                    if (batch) {
                      setPendingBatch(null);
                      setStatusNotice("Cancelled. Nothing was saved.");
                      return;
                    }
                    const res = applyCancelTransition(sessionState, "Cancel");
                    updateSession(res.state);
                    setStatusNotice("Cancelled. Nothing was saved.");
                  }}
                >
                  No
                </Button>
              </div>
              <p className="text-center text-[14px] text-ink-muted">Or tap the mic and say “yes, save”</p>
            </div>
          </div>
        </div>
      ) : null}
      </div>
    </div>
  );
}
