// =====================================================================
// Flova | Voice onboarding
// The phone asks a few short questions in the person's language and reads
// spoken (or typed) replies. When a reply is not understood, it asks again
// more simply, with examples. Pure rules only: the screen does the talking.
// Nothing is saved until the person says "yes" to the summary.
// =====================================================================

import type { IncomeVariability, PayoutPattern, WorkProfile } from "../types/contracts";
import { toPaise } from "../lib/money";
import { extractAmount } from "../voice/extractTransaction";
import { looksLikeDate, wordsToDigits } from "../voice/spokenNumbers";

export type OnbLang = "en" | "hi" | "kn" | "ta" | "te";

export const ONB_LANGS: Array<{ value: OnbLang; label: string; hello: string }> = [
  { value: "en", label: "English", hello: "Welcome" },
  { value: "hi", label: "हिंदी", hello: "स्वागत है" },
  { value: "kn", label: "ಕನ್ನಡ", hello: "ಸ್ವಾಗತ" },
  { value: "ta", label: "தமிழ்", hello: "வரவேற்கிறோம்" },
  { value: "te", label: "తెలుగు", hello: "స్వాగతం" },
];

export type OnbStep = "name" | "work" | "payout" | "variability" | "cod" | "living" | "workCost" | "cushion" | "summary";

export interface OnbAnswers {
  name: string | null;
  work: WorkProfile | null;
  /** Their work in their own words ("Mehendi artist"); saved as profile.work_description. */
  workLabel: string | null;
  /** Typical daily costs of that work ("henna cones or travel"), used in the work-cost question. */
  workCostHint: string | null;
  payout: PayoutPattern | null;
  variability: IncomeVariability | null;
  cod: boolean | null;
  living: number | null; // paise; null = not known
  workCost: number | null;
  cushion: number | null;
}

export const EMPTY_ANSWERS: OnbAnswers = {
  name: null,
  work: null,
  workLabel: null,
  workCostHint: null,
  payout: null,
  variability: null,
  cod: null,
  living: null,
  workCost: null,
  cushion: null,
};

/** Cash for others is asked only of people whose work usually involves it. */
function asksCod(a: OnbAnswers): boolean {
  return a.work === "delivery" || a.work === "driver" || a.work === "service" || a.work === "small_vendor";
}

/** The steps for these answers, in order. */
export function stepsFor(a: OnbAnswers): OnbStep[] {
  const s: OnbStep[] = ["name", "work", "payout", "variability"];
  if (asksCod(a)) s.push("cod");
  s.push("living", "workCost", "cushion", "summary");
  return s;
}

export function nextStep(current: OnbStep, a: OnbAnswers): OnbStep {
  const s = stepsFor(a);
  const i = s.indexOf(current);
  return s[Math.min(i + 1, s.length - 1)];
}

/** Steps a person may answer with "skip" / "don't know". */
export function isOptionalStep(step: OnbStep): boolean {
  return step === "name" || step === "living" || step === "workCost" || step === "cushion";
}

// ---------------------------------------------------------------------
// What Flova says
// ---------------------------------------------------------------------

type Lines = {
  welcome: string;
  name: string;
  work: string;
  payout: string;
  variability: string;
  cod: string;
  living: string;
  workCost: string;
  cushion: string;
  summary: string;
  saved: string;
  gotIt: (name?: string | null) => string;
  retry: Record<Exclude<OnbStep, "summary">, string>;
  change: string;
  confirmRetry: string;
};

const LINES: Record<OnbLang, Lines> = {
  en: {
    welcome: "Hi, I am Flova. I will ask a few quick questions. Just speak your answers.",
    name: "What should I call you?",
    work: "What work do you do?",
    payout: "How do you get paid? Every day, every week, or after each job?",
    variability: "Is your income about the same every week, or does it change?",
    cod: "Do you carry cash for customers or a company, like cash on delivery?",
    living: "About how much do you spend at home each day? Food, rent, family.",
    workCost: "And how much on work each day? Like fuel or phone.",
    cushion: "How much money do you want to always keep safe, for emergencies?",
    summary: "Here is what I heard. Shall I save it?",
    saved: "All set. Welcome to Flova.",
    gotIt: (n) => (n ? `Nice to meet you, ${n}.` : "Got it."),
    retry: {
      name: "Sorry, I did not catch your name. Please say just your name. Or say skip.",
      work: "Sorry, I did not get that. For example: delivery, driving, shop, repair work, daily wage, or farm work.",
      payout: "Sorry, I did not get that. Say: every day, every week, or after each job.",
      variability: "Sorry, I did not get that. Say: same, or it changes.",
      cod: "Please say yes or no.",
      living: "Sorry, I did not get the amount. Say a number like 300. Or say skip.",
      workCost: "Sorry, I did not get the amount. Say a number like 100. Or say skip.",
      cushion: "Sorry, I did not get the amount. Say a number like 2000. Or say skip.",
    },
    change: "What should I change? Name, work, pay, or spending?",
    confirmRetry: "Say yes to save, or tell me what to change.",
  },
  hi: {
    welcome: "आपका स्वागत है, मैं Flova हूँ। कुछ आसान सवाल पूछूँगा। बस बोलकर जवाब दीजिए।",
    name: "मैं आपको किस नाम से बुलाऊँ?",
    work: "आप क्या काम करते हैं?",
    payout: "पैसे कब मिलते हैं? रोज़, हर हफ्ते, या हर काम के बाद?",
    variability: "क्या आपकी कमाई हर हफ्ते लगभग एक जैसी रहती है, या बदलती है?",
    cod: "क्या आप ग्राहकों या कंपनी का कैश रखते हैं, जैसे कैश ऑन डिलीवरी?",
    living: "घर पर रोज़ लगभग कितना खर्च होता है? खाना, किराया, परिवार।",
    workCost: "और काम पर रोज़ कितना खर्च होता है? जैसे पेट्रोल या फोन।",
    cushion: "मुश्किल वक्त के लिए हमेशा कितने पैसे बचाकर रखना चाहते हैं?",
    summary: "मैंने ये सुना। सेव कर दूँ?",
    saved: "हो गया। Flova में आपका स्वागत है।",
    gotIt: (n) => (n ? `आपसे मिलकर अच्छा लगा, ${n}।` : "ठीक है।"),
    retry: {
      name: "माफ़ कीजिए, नाम समझ नहीं आया। बस अपना नाम बोलिए। या बोलिए छोड़ो।",
      work: "समझ नहीं आया। जैसे: डिलीवरी, ड्राइवर, दुकान, रिपेयर का काम, मज़दूरी, या खेती।",
      payout: "समझ नहीं आया। बोलिए: रोज़, हर हफ्ते, या हर काम के बाद।",
      variability: "समझ नहीं आया। बोलिए: एक जैसी, या बदलती है।",
      cod: "कृपया हाँ या नहीं बोलिए।",
      living: "रकम समझ नहीं आई। जैसे 300 बोलिए। या बोलिए छोड़ो।",
      workCost: "रकम समझ नहीं आई। जैसे 100 बोलिए। या बोलिए छोड़ो।",
      cushion: "रकम समझ नहीं आई। जैसे 2000 बोलिए। या बोलिए छोड़ो।",
    },
    change: "क्या बदलना है? नाम, काम, पैसे मिलना, या खर्च?",
    confirmRetry: "सेव करने के लिए हाँ बोलिए, या बताइए क्या बदलना है।",
  },
  kn: {
    welcome: "ಸ್ವಾಗತ, ನಾನು Flova. ಕೆಲವು ಸುಲಭ ಪ್ರಶ್ನೆ ಕೇಳ್ತೀನಿ. ಮಾತಾಡಿ ಉತ್ತರ ಕೊಡಿ.",
    name: "ನಿಮ್ಮನ್ನು ಏನಂತ ಕರೀಲಿ?",
    work: "ನೀವು ಏನು ಕೆಲಸ ಮಾಡ್ತೀರಿ?",
    payout: "ಹಣ ಯಾವಾಗ ಸಿಗುತ್ತೆ? ಪ್ರತಿದಿನ, ಪ್ರತಿ ವಾರ, ಅಥವಾ ಪ್ರತಿ ಕೆಲಸ ಆದ ಮೇಲೆ?",
    variability: "ನಿಮ್ಮ ಸಂಪಾದನೆ ಪ್ರತಿ ವಾರ ಸುಮಾರು ಒಂದೇ ಇರುತ್ತಾ, ಅಥವಾ ಬದಲಾಗುತ್ತಾ?",
    cod: "ಗ್ರಾಹಕರ ಅಥವಾ ಕಂಪನಿಯ ಕ್ಯಾಶ್ ನಿಮ್ಮ ಹತ್ರ ಇರುತ್ತಾ, ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ ತರ?",
    living: "ಮನೆಗೆ ದಿನಕ್ಕೆ ಸುಮಾರು ಎಷ್ಟು ಖರ್ಚಾಗುತ್ತೆ? ಊಟ, ಬಾಡಿಗೆ, ಕುಟುಂಬ.",
    workCost: "ಕೆಲಸಕ್ಕೆ ದಿನಕ್ಕೆ ಎಷ್ಟು ಖರ್ಚಾಗುತ್ತೆ? ಪೆಟ್ರೋಲ್ ಅಥವಾ ಫೋನ್ ತರ.",
    cushion: "ತುರ್ತು ಸಮಯಕ್ಕೆ ಯಾವಾಗಲೂ ಎಷ್ಟು ಹಣ ಉಳಿಸಿಡಬೇಕು?",
    summary: "ನಾನು ಕೇಳಿದ್ದು ಇದು. ಉಳಿಸಲಾ?",
    saved: "ಆಯ್ತು. Flova ಗೆ ಸ್ವಾಗತ.",
    gotIt: (n) => (n ? `ನಿಮ್ಮನ್ನು ಭೇಟಿಯಾಗಿ ಖುಷಿ, ${n}.` : "ಸರಿ."),
    retry: {
      name: "ಕ್ಷಮಿಸಿ, ಹೆಸರು ಕೇಳಿಸಲಿಲ್ಲ. ನಿಮ್ಮ ಹೆಸರು ಮಾತ್ರ ಹೇಳಿ. ಅಥವಾ ಬಿಡಿ ಅನ್ನಿ.",
      work: "ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಉದಾಹರಣೆಗೆ: ಡೆಲಿವರಿ, ಡ್ರೈವರ್, ಅಂಗಡಿ, ರಿಪೇರಿ ಕೆಲಸ, ಕೂಲಿ, ಅಥವಾ ಕೃಷಿ.",
      payout: "ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಹೇಳಿ: ಪ್ರತಿದಿನ, ಪ್ರತಿ ವಾರ, ಅಥವಾ ಪ್ರತಿ ಕೆಲಸ ಆದ ಮೇಲೆ.",
      variability: "ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಹೇಳಿ: ಒಂದೇ, ಅಥವಾ ಬದಲಾಗುತ್ತೆ.",
      cod: "ದಯವಿಟ್ಟು ಹೌದು ಅಥವಾ ಇಲ್ಲ ಅನ್ನಿ.",
      living: "ಮೊತ್ತ ಅರ್ಥ ಆಗಲಿಲ್ಲ. 300 ತರ ಹೇಳಿ. ಅಥವಾ ಬಿಡಿ ಅನ್ನಿ.",
      workCost: "ಮೊತ್ತ ಅರ್ಥ ಆಗಲಿಲ್ಲ. 100 ತರ ಹೇಳಿ. ಅಥವಾ ಬಿಡಿ ಅನ್ನಿ.",
      cushion: "ಮೊತ್ತ ಅರ್ಥ ಆಗಲಿಲ್ಲ. 2000 ತರ ಹೇಳಿ. ಅಥವಾ ಬಿಡಿ ಅನ್ನಿ.",
    },
    change: "ಏನು ಬದಲಾಯಿಸಬೇಕು? ಹೆಸರು, ಕೆಲಸ, ಹಣ ಸಿಗೋದು, ಅಥವಾ ಖರ್ಚು?",
    confirmRetry: "ಉಳಿಸಲು ಹೌದು ಅನ್ನಿ, ಅಥವಾ ಏನು ಬದಲಾಯಿಸಬೇಕು ಹೇಳಿ.",
  },
  ta: {
    welcome: "வரவேற்கிறேன், நான் Flova. சில எளிய கேள்விகள் கேட்கிறேன். பேசி பதில் சொல்லுங்கள்.",
    name: "உங்களை எப்படி அழைக்கட்டும்?",
    work: "நீங்கள் என்ன வேலை செய்கிறீர்கள்?",
    payout: "பணம் எப்போது கிடைக்கும்? தினமும், வாரம் ஒருமுறை, அல்லது ஒவ்வொரு வேலை முடிந்ததும்?",
    variability: "உங்கள் வருமானம் ஒவ்வொரு வாரமும் ஒரே மாதிரி இருக்குமா, அல்லது மாறுமா?",
    cod: "வாடிக்கையாளர் அல்லது நிறுவனத்தின் பணம் உங்களிடம் இருக்குமா, கேஷ் ஆன் டெலிவரி போல?",
    living: "வீட்டுக்கு தினமும் சுமார் எவ்வளவு செலவாகும்? சாப்பாடு, வாடகை, குடும்பம்.",
    workCost: "வேலைக்கு தினமும் எவ்வளவு செலவாகும்? பெட்ரோல் அல்லது போன் போல.",
    cushion: "அவசர காலத்துக்கு எப்போதும் எவ்வளவு பணம் சேமித்து வைக்க வேண்டும்?",
    summary: "நான் கேட்டது இது. சேமிக்கட்டுமா?",
    saved: "முடிந்தது. Flova க்கு வரவேற்கிறோம்.",
    gotIt: (n) => (n ? `உங்களை சந்தித்ததில் மகிழ்ச்சி, ${n}.` : "சரி."),
    retry: {
      name: "மன்னிக்கவும், பெயர் கேட்கவில்லை. உங்கள் பெயர் மட்டும் சொல்லுங்கள். அல்லது வேண்டாம் என்று சொல்லுங்கள்.",
      work: "புரியவில்லை. உதாரணம்: டெலிவரி, டிரைவர், கடை, ரிப்பேர் வேலை, கூலி, அல்லது விவசாயம்.",
      payout: "புரியவில்லை. சொல்லுங்கள்: தினமும், வாரம், அல்லது ஒவ்வொரு வேலை முடிந்ததும்.",
      variability: "புரியவில்லை. சொல்லுங்கள்: ஒரே மாதிரி, அல்லது மாறும்.",
      cod: "ஆமாம் அல்லது இல்லை என்று சொல்லுங்கள்.",
      living: "தொகை புரியவில்லை. 300 போல சொல்லுங்கள். அல்லது வேண்டாம் என்று சொல்லுங்கள்.",
      workCost: "தொகை புரியவில்லை. 100 போல சொல்லுங்கள். அல்லது வேண்டாம் என்று சொல்லுங்கள்.",
      cushion: "தொகை புரியவில்லை. 2000 போல சொல்லுங்கள். அல்லது வேண்டாம் என்று சொல்லுங்கள்.",
    },
    change: "எதை மாற்ற வேண்டும்? பெயர், வேலை, சம்பளம், அல்லது செலவு?",
    confirmRetry: "சேமிக்க ஆமாம் சொல்லுங்கள், அல்லது எதை மாற்ற வேண்டும் என்று சொல்லுங்கள்.",
  },
  te: {
    welcome: "స్వాగతం, నేను Flova. కొన్ని సులభమైన ప్రశ్నలు అడుగుతాను. మాట్లాడి జవాబు చెప్పండి.",
    name: "మిమ్మల్ని ఏమని పిలవాలి?",
    work: "మీరు ఏ పని చేస్తారు?",
    payout: "డబ్బు ఎప్పుడు వస్తుంది? ప్రతి రోజు, ప్రతి వారం, లేదా ప్రతి పని అయ్యాక?",
    variability: "మీ సంపాదన ప్రతి వారం దాదాపు ఒకేలా ఉంటుందా, లేదా మారుతుందా?",
    cod: "కస్టమర్ల లేదా కంపెనీ డబ్బు మీ దగ్గర ఉంటుందా, క్యాష్ ఆన్ డెలివరీ లాగా?",
    living: "ఇంటికి రోజుకు సుమారు ఎంత ఖర్చవుతుంది? భోజనం, అద్దె, కుటుంబం.",
    workCost: "పనికి రోజుకు ఎంత ఖర్చవుతుంది? పెట్రోల్ లేదా ఫోన్ లాగా.",
    cushion: "అత్యవసరానికి ఎప్పుడూ ఎంత డబ్బు దాచి ఉంచాలి?",
    summary: "నేను విన్నది ఇది. సేవ్ చేయనా?",
    saved: "అయిపోయింది. Flova కి స్వాగతం.",
    gotIt: (n) => (n ? `మిమ్మల్ని కలవడం సంతోషం, ${n}.` : "సరే."),
    retry: {
      name: "క్షమించండి, పేరు వినపడలేదు. మీ పేరు మాత్రమే చెప్పండి. లేదా వద్దు అనండి.",
      work: "అర్థం కాలేదు. ఉదాహరణకు: డెలివరీ, డ్రైవర్, షాప్, రిపేర్ పని, కూలీ, లేదా వ్యవసాయం.",
      payout: "అర్థం కాలేదు. చెప్పండి: ప్రతి రోజు, ప్రతి వారం, లేదా ప్రతి పని అయ్యాక.",
      variability: "అర్థం కాలేదు. చెప్పండి: ఒకేలా, లేదా మారుతుంది.",
      cod: "దయచేసి అవును లేదా లేదు అనండి.",
      living: "మొత్తం అర్థం కాలేదు. 300 లాగా చెప్పండి. లేదా వద్దు అనండి.",
      workCost: "మొత్తం అర్థం కాలేదు. 100 లాగా చెప్పండి. లేదా వద్దు అనండి.",
      cushion: "మొత్తం అర్థం కాలేదు. 2000 లాగా చెప్పండి. లేదా వద్దు అనండి.",
    },
    change: "ఏమి మార్చాలి? పేరు, పని, డబ్బు వచ్చే విధానం, లేదా ఖర్చు?",
    confirmRetry: "సేవ్ చేయడానికి అవును అనండి, లేదా ఏమి మార్చాలో చెప్పండి.",
  },
};

export function lines(lang: OnbLang): Lines {
  return LINES[lang] ?? LINES.en;
}

/** "And how much on work each day? Like {costs}." in each language, when Flova knows the person's work. */
const WORK_COST_WITH: Record<OnbLang, (x: string) => string> = {
  en: (x) => `And how much on work each day? Like ${x}.`,
  hi: (x) => `और काम पर रोज़ कितना खर्च होता है? जैसे ${x}।`,
  kn: (x) => `ಕೆಲಸಕ್ಕೆ ದಿನಕ್ಕೆ ಎಷ್ಟು ಖರ್ಚಾಗುತ್ತೆ? ${x} ತರ.`,
  ta: (x) => `வேலைக்கு தினமும் எவ்வளவு செலவாகும்? ${x} போல.`,
  te: (x) => `పనికి రోజుకు ఎంత ఖర్చవుతుంది? ${x} లాగా.`,
};

export function questionFor(step: OnbStep, lang: OnbLang, a?: OnbAnswers): string {
  if (step === "workCost" && a?.workCostHint) return (WORK_COST_WITH[lang] ?? WORK_COST_WITH.en)(a.workCostHint);
  return lines(lang)[step];
}

export function retryFor(step: OnbStep, lang: OnbLang): string {
  return step === "summary" ? lines(lang).confirmRetry : lines(lang).retry[step];
}

/** Which language the person named: "Kannada", "ಕನ್ನಡ", "Hindi", "हिंदी"… */
export function readLanguage(text: string): OnbLang | null {
  const t = text.toLowerCase();
  if (/\b(kannada|kanada)\b|ಕನ್ನಡ/.test(t)) return "kn";
  if (/\b(hindi)\b|हिंदी|हिन्दी/.test(t)) return "hi";
  if (/\b(tamil)\b|தமிழ்/.test(t)) return "ta";
  if (/\b(telugu)\b|తెలుగు/.test(t)) return "te";
  if (/\b(english|angrezi)\b|अंग्रेज़ी|अंग्रेजी|ಇಂಗ್ಲಿಷ್|ஆங்கிலம்|ఇంగ్లీష్/.test(t)) return "en";
  return null;
}

// ---------------------------------------------------------------------
// Reading replies
// ---------------------------------------------------------------------

const SKIP_RE =
  /^\s*(no|none|nothing|later|pass)\b|\b(skip|not sure|don'?t know|dont know|no idea|leave it|next question)\b|छोड़ो|छोड़ दो|पता नहीं|मालूम नहीं|नहीं पता|ಬಿಡಿ|ಗೊತ್ತಿಲ್ಲ|ಬೇಡ|வேண்டாம்|தெரியாது|விடுங்கள்|వద్దు|తెలియదు|వదిలేయండి/iu;

/** Not knowing the amount: kept as unknown, never as ₹0. */
const DONT_KNOW_RE =
  /\b(skip|not sure|don'?t know|dont know|no idea|not known|can'?t say|leave it|next question|pata nahi|pata nahin|maloom nahi|malum nahi|gottilla|theriyadhu|teliyadu)\b|पता नहीं|मालूम नहीं|नहीं पता|छोड़ो|छोड़ दो|ಗೊತ್ತಿಲ್ಲ|ಬಿಡಿ|தெரியாது|விடுங்கள்|తెలియదు|వదిలేయండి/iu;

/** Saying the amount is nothing: ₹0, a known amount. */
const ZERO_RE =
  /^\s*(?:₹|rs\.?\s*)?0+(?:\.0+)?\s*(?:rs|rupees?)?\s*$|\b(zero|nothing|none|nil|no expense|no cost|don'?t spend|spend nothing|kuch nahi|kuch nahin|kuchh nahi|kuchh nahin|kuch bhi nahi|kuch bhi nahin|zero rupees?)\b|शून्य|ज़ीरो|जीरो|कुछ नहीं|कुछ भी नहीं|ಸೊನ್ನೆ|ಏನೂ ಇಲ್ಲ|ಏನೂ ಖರ್ಚಿಲ್ಲ|பூஜ்யம்|ஒன்றும் இல்லை|எதுவும் இல்லை|సున్నా|ఏమీ లేదు|ఏమి లేదు/iu;

export function isZeroAmount(text: string): boolean {
  return ZERO_RE.test(text) && !DONT_KNOW_RE.test(text);
}

export function isSkip(text: string): boolean {
  return SKIP_RE.test(text);
}

const YES_RE = /\b(yes|yeah|yep|yup|haan|han|ha|ji|sure|ok|okay|correct|right|save|do it|haudu|houdu|sari|aamam|aama|avunu|sare)\b|हाँ|हां|जी|ठीक है|सेव|ಹೌದು|ಹೂಂ|ಸರಿ|ಉಳಿಸಿ|ஆமாம்|ஆம்|ஆமா|சரி|சேமி|అవును|సరే|సేవ్/iu;
const NO_RE = /\b(no|nope|nahi|nahin|not|never|don'?t|illa|illai|ledu|beda|venda)\b|नहीं|नही|ना\b|ಇಲ್ಲ|ಬೇಡ|ಇಲ್ಲಾ|இல்லை|வேண்டாம்|లేదు|వద్దు/iu;

/** Yes / no from a short reply; null when it is neither (or both). */
export function readYesNo(text: string): boolean | null {
  const yes = YES_RE.test(text);
  const no = NO_RE.test(text);
  if (yes === no) return null;
  return yes;
}

const NAME_LEAD_RE =
  /^\s*(?:(?:my\s+name\s+is|my\s+name's|i\s+am|i'm|call\s+me|it'?s|this\s+is|mera\s+naam|naam)\s+)|^\s*(?:मेरा\s+नाम|मुझे|मैं)\s+|^\s*(?:ನಾನು)\s+|^\s*(?:நான்)\s+|^\s*(?:నేను)\s+|^\s*(?:ನನ್ನ\s+ಹೆಸರು)\s+|^\s*(?:என்\s+பெயர்)\s+|^\s*(?:నా\s+పేరు)\s+/iu;
const NAME_TAIL_RE = /\s+(?:hai|hoon|hu|है|हूँ|हूं|बुलाइए|कहिए|ಅಂತ|ಎಂದು|ಆಗಿದೆ|ಕರೀರಿ|என்று|அழையுங்கள்|అని|పిలవండి)\s*$/iu;

/** A name from "My name is Ravi", "Ravi", "मेरा नाम सुनीता है", "ನನ್ನ ಹೆಸರು ರಾಮು". */
export function readName(text: string): string | null {
  let t = text.trim().replace(/[.!?,।]+$/u, "");
  t = t.replace(NAME_LEAD_RE, "").replace(NAME_TAIL_RE, "").trim();
  t = t.replace(/^(?:is|naam|name)\s+/i, "");
  if (!t || /\d/.test(t) || isSkip(t)) return null;
  const words = t.split(/\s+/).filter((w) => /^[\p{L}\p{M}'-]+$/u.test(w));
  if (words.length === 0 || words.length > 3) return null;
  return words
    .slice(0, 2)
    .map((w) => (/^[a-z]/i.test(w) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}

const WORK_RULES: Array<{ re: RegExp; work: WorkProfile }> = [
  { re: /deliver|swiggy|zomato|zepto|blinkit|dunzo|courier|parcel|amazon|flipkart|डिलीवरी|डिलिवरी|स्विगी|ज़ोमैटो|जोमैटो|ज़ेप्टो|जेप्टो|ब्लिंकिट|कूरियर|पार्सल|ಡೆಲಿವರಿ|ಸ್ವಿಗ್ಗಿ|ಜೊಮ್ಯಾಟೊ|ಝೊಮ್ಯಾಟೊ|ಜೆಪ್ಟೋ|ಕೊರಿಯರ್|டெலிவரி|ஸ்விக்கி|சொமேட்டோ|ஜொமாட்டோ|கூரியர்|డెలివరీ|స్విగ్గీ|జొమాటో|కొరియర్/iu, work: "delivery" },
  { re: /driv|auto|rickshaw|\bcab\b|taxi|uber|\bola\b|rapido|ड्राइवर|ड्राइविंग|ऑटो|टैक्सी|गाड़ी चला|उबर|ओला|रैपिडो|कैब|ಉಬರ್|ಓಲಾ|ರ್ಯಾಪಿಡೋ|ಕ್ಯಾಬ್|ஊபர்|ஓலா|ரேபிடோ|கேப்|ఉబర్|ఓలా|ర్యాపిడో|క్యాబ్|ಡ್ರೈವರ್|ಆಟೋ|ಟ್ಯಾಕ್ಸಿ|டிரைவர்|ஓட்டுநர்|ஆட்டோ|டாக்ஸி|డ్రైవర్|ఆటో|టాక్సీ/iu, work: "driver" },
  { re: /farm|agricultur|harvest|season|खेती|किसान|ಕೃಷಿ|ರೈತ|விவசாய|விவசாயி|వ్యవసాయ|రైతు/iu, work: "seasonal_worker" },
  { re: /daily wage|labou?r|construction|mason|helper|coolie|मजदूर|मज़दूर|मजदूरी|दिहाड़ी|ಕೂಲಿ|ಕಟ್ಟಡ|கூலி|கட்டிட|కూలీ|కూలి|నిర్మాణ/iu, work: "daily_wage" },
  { re: /\bshop\b|store|vendor|stall|\bcart\b|selling|\bsell\b|kirana|hawker|दुकान|ठेला|शॉप|स्टॉल|किराना|सब्जी|ಅಂಗಡಿ|ಶಾಪ್|ತರಕಾರಿ|கடை|ஷாப்|காய்கறி|దుకాణం|షాప్|అంగడి|కూరగాయ/iu, work: "small_vendor" },
  { re: /plumb|electric|repair|mechanic|carpent|paint|clean|maid|\bcook\b|beaut|salon|technician|tailor|मिस्त्री|प्लंबर|मैकेनिक|रिपेयर|बिजली का काम|दर्जी|ಮೆಕ್ಯಾನಿಕ್|ರಿಪೇರಿ|ಪ್ಲಂಬರ್|ಎಲೆಕ್ಟ್ರಿಷಿಯನ್|ಟೈಲರ್|மெக்கானிக்|ரிப்பேர்|பிளம்பர்|தையல்|మెకానిక్|రిపేర్|ప్లంబర్|దర్జీ/iu, work: "service" },
  { re: /freelanc|design|develop|tutor|teach|tuition|photograph|writer|online|ट्यूशन|पढ़ा|फ्रीलांस|डिज़ाइन|ಟ್ಯೂಷನ್|ಪಾಠ|ಫ್ರೀಲಾನ್ಸ್|டியூஷன்|ஃப்ரீலான்ஸ்|ట్యూషన్|ఫ్రీలాన్స్/iu, work: "freelancer" },
  { re: /business|बिजनेस|बिज़नेस|व्यापार|ಬಿಸಿನೆಸ್|ವ್ಯಾಪಾರ|பிசினஸ்|வியாபாரம்|బిజినెస్|వ్యాపారం/iu, work: "independent_business" },
  { re: /\bother\b|something else|कुछ और|दूसरा|ಬೇರೆ|வேறு|వేరే/iu, work: "other" },
];

export function readWork(text: string): WorkProfile | null {
  for (const r of WORK_RULES) if (r.re.test(text)) return r.work;
  return null;
}

/**
 * The person's work in their own words, from any answer to "What work do you do?": "I am a tailor"
 * → "Tailor", "mehendi at weddings" → "Mehendi at weddings". Null when the reply is not a work answer
 * (yes / no, skip, "other", a number, too long to be one).
 */
export function workWords(text: string): string | null {
  let t = text.trim().replace(/[.!?।]+$/u, "").trim();
  if (t.length < 2 || t.length > 120 || /^\d+$/.test(t) || isSkip(t)) return null;
  if (readYesNo(t) !== null && t.split(/\s+/).length <= 2) return null;
  if (/^(other|something else|कुछ और|दूसरा|ಬೇರೆ|வேறு|వేరే)$/iu.test(t)) return null;
  // Fillers and noise the mic catches are not work: "hmm", "umm", "hello", "what?", "हम्म", "अच्छा".
  if (/^(h+m+|m+h*m*|u+m+|u+h+|a+h+|e+r+m*|o+h+|hello|hi|hey|what|sorry|pardon|again|wait|haan|han|ha|hm|acha|accha|achha|ok|okay|yeah|hmm+|हम्म+|हाँ|हां|अच्छा|क्या|ಹಾ|ಏನು|என்ன|ஆமா|ఏంటి|ఆ)$/iu.test(t)) return null;
  if (!/[\p{L}\p{M}]{2,}/u.test(t)) return null;
  t = t
    .replace(/^(so|well|okay|ok|actually|basically)[,\s]+/i, "")
    .replace(/^(i am|i'm|im|i work as|i work in|i work at|i do|i run|i have|my work is|my job is|i'm working as|i am working as|working as)\s+/i, "")
    .replace(/^(an?|the)\s+/i, "")
    .replace(/^(मैं|मै|ನಾನು|நான்|నేను)\s+/u, "")
    .replace(/\s+(हूँ|हूं|करता हूँ|करती हूँ|करता हूं|करती हूं|ಮಾಡ್ತೀನಿ|ಮಾಡುತ್ತೇನೆ|செய்கிறேன்|చేస్తాను)$/u, "")
    .trim();
  if (t.length < 2) return null;
  if (t.length > 60) t = t.slice(0, 60).replace(/\s+\S*$/, "");
  return /^[a-z]/.test(t) ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

/** "Everyday.", "every-day" and "Daily!" read the same as "every day" / "daily". */
function normalizeSpoken(text: string): string {
  return text.toLowerCase().replace(/[-–—]/g, " ").replace(/[.,!?।:;"'“”]/gu, " ").replace(/\s+/g, " ").trim();
}

// "everyday" is one word in most speech-to-text output; Hinglish "har din", "roj" are common too.
const DAILY_PAY_RE =
  /\bevery ?day\b|\bevry ?day\b|\bevery single day\b|\bday by day\b|each day|एवरी ?डे|एव्री ?डे|ಎವ್ರಿ ?ಡೇ|ಎವರಿ ?ಡೇ|எவ்ரி ?டே|எவரி ?டே|ఎవ్రీ ?డే|ఎవరీ ?డే|\bdaily\b|per day|day to day|\bhar (din|roz|roj)\b|\broz\b|\brozana\b|\broj\b|\brojana\b|din ke din|डेली|ಡೈಲಿ|டெய்லி|డైలీ|रोज़|रोज|रोजाना|रोज़ाना|हर दिन|प्रतिदिन|ಪ್ರತಿದಿನ|ದಿನಾ|ದಿನಾಲೂ|தினமும்|தினசரி|ప్రతి రోజు|రోజూ|ప్రతిరోజు/iu;
// A clear "paid per job / order / trip" phrase. It wins over a daily word ("after each order, every day").
const PER_JOB_RE =
  /each job|every job|per job|per order|every order|each order|per trip|each trip|every trip|after (each|every|the) ?(job|order|trip)|after (a|the) job|हर काम|काम के बाद|हर ऑर्डर|ಪ್ರತಿ ಕೆಲಸ|ಕೆಲಸ ಆದ ಮೇಲೆ|ಕೆಲಸ ಮುಗಿದ ಮೇಲೆ|ஒவ்வொரு வேலை|வேலை முடிந்ததும்|ప్రతి పని|పని అయ్యాక/iu;

export function readPayout(raw: string): PayoutPattern | null {
  const text = normalizeSpoken(raw);
  if (PER_JOB_RE.test(text)) return "per_job";
  // A daily word beats a loose "trip" / "after work": "every day after my trips" is paid daily.
  if (DAILY_PAY_RE.test(text)) return "daily";
  if (/\btrips?\b|after (the )?work\b/i.test(text)) return "per_job";
  if (/week|वीकली|ವೀಕ್ಲಿ|வீக்லி|వీక్లీ|हफ्ते|हफ़्ते|सप्ताह|ವಾರ|வாரம்|வாரத்துக்கு|వారం|వారానికి/iu.test(text)) return "weekly";
  if (/month|salary|महीना|मंथली|ಮಂತ್ಲಿ|மந்த்லி|మంత్లీ|महीने|तनख्वाह|सैलरी|ತಿಂಗಳು|ಸಂಬಳ|மாதம்|சம்பளம்|నెల|జీతం/iu.test(text)) return "milestone";
  if (/differ|change|vari|no fixed|anytime|any time|kabhi bhi|कभी भी|अलग अलग|ಬೇರೆ ಬೇರೆ|ಯಾವಾಗ ಬೇಕಾದರೂ|வேறு வேறு|எப்போது வேண்டுமானாலும்|వేర్వేరు|ఎప్పుడైనా/iu.test(text)) return "variable";
  return null;
}

export function readVariability(text: string): IncomeVariability | null {
  if (/season|festival|सीज़न|सीजन|त्योहार|ಸೀಸನ್|ಹಬ್ಬ|சீசன்|பண்டிகை|సీజన్|పండుగ/iu.test(text)) return "seasonal";
  if (/hard to say|don'?t know|not sure|unpredict|no idea|पता नहीं|कह नहीं सकते|ಗೊತ್ತಿಲ್ಲ|ಹೇಳೋಕಾಗಲ್ಲ|தெரியாது|சொல்ல முடியாது|తెలియదు|చెప్పలేను/iu.test(text)) return "unpredictable";
  if (/chang|differ|vari|up and down|goes up|kam zyada|kabhi kam|कभी कम|कभी ज्यादा|कभी ज़्यादा|कम ज़्यादा|कम ज्यादा|कम-ज्यादा|बदल|ऊपर नीचे|ಬದಲಾ|ಹೆಚ್ಚು ಕಡಿಮೆ|மாறும்|மாறுது|ஏற்ற இறக்கம்|మారుతుంది|మారుతు|ఎక్కువ తక్కువ/iu.test(text)) return "variable";
  if (/same|fixed|सेम|ಸೇಮ್|steady|regular|stable|एक जैसी|एक जैसा|बराबर|फिक्स|ಒಂದೇ|ಸಮ|ஒரே மாதிரி|நிலையான|ఒకేలా|స్థిరం/iu.test(text)) return "regular";
  // "Is it about the same?" answered with yes / no
  const yn = readYesNo(text);
  if (yn === true) return "regular";
  if (yn === false) return "variable";
  return null;
}

/** An amount in paise from "about 300", "तीन सौ", "ಐನೂರು ರೂಪಾಯಿ"; null when none (a date is never an amount). */
export function readRupees(text: string): number | null {
  if (looksLikeDate(text) && !/₹|\brs\b|rupee|रुपय|रुपए|ರೂಪಾಯಿ|ரூபாய்|రూపాయ/i.test(text)) return null;
  const raw = extractAmount(wordsToDigits(text));
  if (!raw) return null;
  try {
    const p = toPaise(raw);
    return p > 0 && p <= 100_000_000 ? p : null; // at most ₹10,00,000
  } catch {
    return null;
  }
}

/** Which answer to change from "change my name", "काम बदलो", "ಖರ್ಚು". */
export function readChangeTarget(text: string): OnbStep | null {
  if (/name|नाम|ಹೆಸರು|பெயர்|పేరు/iu.test(text)) return "name";
  if (/work|job|काम|ಕೆಲಸ|வேலை|పని/iu.test(text)) return "work";
  if (/pay|paid|get money|पैसे मिल|ಹಣ ಸಿಗ|சம்பளம்|డబ్బు వచ్చే/iu.test(text)) return "payout";
  if (/spend|spending|cost|expense|खर्च|ಖರ್ಚು|செலவு|ఖర్చు/iu.test(text)) return "living";
  if (/safe|emergency|बचा|ಉಳಿಸಿ|சேமி|దాచ/iu.test(text)) return "cushion";
  return null;
}

export type ReadResult = { ok: true; answers: OnbAnswers; ack: string } | { ok: false };

/** Reads one reply for one step. Optional steps accept "skip"; nothing is ever guessed. */
export function readAnswer(step: OnbStep, text: string, a: OnbAnswers, lang: OnbLang): ReadResult {
  const L = lines(lang);
  const t = text.trim();
  if (!t) return { ok: false };
  switch (step) {
    case "name": {
      if (isSkip(t)) return { ok: true, answers: { ...a, name: null }, ack: L.gotIt(null) };
      const name = readName(t);
      return name ? { ok: true, answers: { ...a, name }, ack: L.gotIt(name) } : { ok: false };
    }
    case "work": {
      // Any real answer is accepted: known words pick the work type now; anything else is kept in the
      // person's own words as "other" and refined in the background (see services/workUnderstanding).
      const work = readWork(t);
      const workLabel = workWords(t);
      if (work) return { ok: true, answers: { ...a, work, workLabel: work === "other" ? a.workLabel : workLabel }, ack: L.gotIt(null) };
      if (workLabel) return { ok: true, answers: { ...a, work: "other", workLabel, workCostHint: null }, ack: L.gotIt(null) };
      return { ok: false };
    }
    case "payout": {
      const payout = readPayout(t);
      return payout ? { ok: true, answers: { ...a, payout }, ack: L.gotIt(null) } : { ok: false };
    }
    case "variability": {
      const variability = readVariability(t);
      return variability ? { ok: true, answers: { ...a, variability }, ack: L.gotIt(null) } : { ok: false };
    }
    case "cod": {
      const cod = readYesNo(t);
      return cod === null ? { ok: false } : { ok: true, answers: { ...a, cod }, ack: L.gotIt(null) };
    }
    case "living":
    case "workCost":
    case "cushion": {
      // "Don't know" / "skip" → unknown (never guessed). "Zero" / "nothing" → ₹0 (known).
      if (DONT_KNOW_RE.test(t)) return { ok: true, answers: { ...a, [step]: null }, ack: L.gotIt(null) };
      if (isZeroAmount(t)) return { ok: true, answers: { ...a, [step]: 0 }, ack: L.gotIt(null) };
      const p = readRupees(t);
      if (p !== null) return { ok: true, answers: { ...a, [step]: p }, ack: L.gotIt(null) };
      if (isSkip(t)) return { ok: true, answers: { ...a, [step]: null }, ack: L.gotIt(null) };
      return { ok: false };
    }
    case "summary":
      return { ok: false };
  }
}

/**
 * Removes Flova's own words that the mic caught at the start of a reply: after "…किस नाम से बुलाऊँ?"
 * the reply "बुलाऊँ रवि" becomes "रवि". Only a leading run of words from the end of the spoken line goes.
 */
export function stripEcho(reply: string, spoken: string): string {
  const norm = (w: string) => w.toLowerCase().replace(/[.,!?।:;"'“”]/gu, "");
  const said = new Set(spoken.split(/\s+/).map(norm).filter(Boolean));
  const words = reply.trim().split(/\s+/);
  let i = 0;
  while (i < words.length - 1 && said.has(norm(words[i]))) i++;
  return words.slice(i).join(" ");
}

/** Local words for the summary card values. */
const VALUE_TEXT: Record<Exclude<OnbLang, "en">, { work: Record<WorkProfile, string>; payout: Record<PayoutPattern, string>; variability: Record<IncomeVariability, string> }> = {
  hi: {
    work: { delivery: "डिलीवरी", driver: "ड्राइवर / टैक्सी", service: "सर्विस / रिपेयर", freelancer: "फ्रीलांस", independent_business: "अपना बिज़नेस", small_vendor: "दुकान / ठेला", daily_wage: "मज़दूरी", seasonal_worker: "खेती / सीज़न का काम", other: "दूसरा काम" },
    payout: { daily: "रोज़", weekly: "हर हफ्ते", per_job: "हर काम के बाद", milestone: "महीने में", variable: "कोई तय समय नहीं" },
    variability: { regular: "लगभग एक जैसी", variable: "बदलती रहती है", unpredictable: "पता नहीं", seasonal: "सीज़न पर", intermittent: "कभी-कभी" },
  },
  kn: {
    work: { delivery: "ಡೆಲಿವರಿ", driver: "ಡ್ರೈವರ್ / ಟ್ಯಾಕ್ಸಿ", service: "ಸರ್ವೀಸ್ / ರಿಪೇರಿ", freelancer: "ಫ್ರೀಲಾನ್ಸ್", independent_business: "ಸ್ವಂತ ವ್ಯಾಪಾರ", small_vendor: "ಅಂಗಡಿ", daily_wage: "ಕೂಲಿ", seasonal_worker: "ಕೃಷಿ / ಸೀಸನ್ ಕೆಲಸ", other: "ಬೇರೆ ಕೆಲಸ" },
    payout: { daily: "ಪ್ರತಿದಿನ", weekly: "ಪ್ರತಿ ವಾರ", per_job: "ಪ್ರತಿ ಕೆಲಸದ ನಂತರ", milestone: "ತಿಂಗಳಿಗೆ", variable: "ನಿಗದಿ ಇಲ್ಲ" },
    variability: { regular: "ಸುಮಾರು ಒಂದೇ", variable: "ಬದಲಾಗುತ್ತೆ", unpredictable: "ಗೊತ್ತಿಲ್ಲ", seasonal: "ಸೀಸನ್ ಮೇಲೆ", intermittent: "ಆಗಾಗ" },
  },
  ta: {
    work: { delivery: "டெலிவரி", driver: "டிரைவர் / டாக்ஸி", service: "சர்வீஸ் / ரிப்பேர்", freelancer: "ஃப்ரீலான்ஸ்", independent_business: "சொந்த வியாபாரம்", small_vendor: "கடை", daily_wage: "கூலி", seasonal_worker: "விவசாயம் / சீசன் வேலை", other: "வேறு வேலை" },
    payout: { daily: "தினமும்", weekly: "வாரம் ஒருமுறை", per_job: "ஒவ்வொரு வேலைக்குப் பிறகு", milestone: "மாதம் ஒருமுறை", variable: "நிலையான நேரம் இல்லை" },
    variability: { regular: "ஒரே மாதிரி", variable: "மாறும்", unpredictable: "தெரியாது", seasonal: "சீசனைப் பொறுத்து", intermittent: "அவ்வப்போது" },
  },
  te: {
    work: { delivery: "డెలివరీ", driver: "డ్రైవర్ / టాక్సీ", service: "సర్వీస్ / రిపేర్", freelancer: "ఫ్రీలాన్స్", independent_business: "సొంత వ్యాపారం", small_vendor: "షాప్", daily_wage: "కూలీ", seasonal_worker: "వ్యవసాయం / సీజన్ పని", other: "వేరే పని" },
    payout: { daily: "ప్రతి రోజు", weekly: "ప్రతి వారం", per_job: "ప్రతి పని తర్వాత", milestone: "నెలకు", variable: "నిర్ణీత సమయం లేదు" },
    variability: { regular: "దాదాపు ఒకేలా", variable: "మారుతుంది", unpredictable: "తెలియదు", seasonal: "సీజన్ బట్టి", intermittent: "అప్పుడప్పుడు" },
  },
};

/** A summary value in the person's language; null means use the English label. */
export function localValue(lang: OnbLang, kind: "work" | "payout" | "variability", value: string): string | null {
  if (lang === "en") return null;
  const table = VALUE_TEXT[lang][kind] as Record<string, string>;
  return table[value] ?? null;
}
