export interface BiText {
  en: string;
  hi: string;
}

export const L = {
  spendToday: { en: "You can spend today", hi: "आज खर्च कर सकते हैं" },
  spendWeek: { en: "You can spend this week", hi: "इस हफ्ते खर्च कर सकते हैं" },
  tellCash: { en: "Tell FLOVA your cash", hi: "पैसा बताओ" },
  today: { en: "Today", hi: "आज" },
  moneyInHand: { en: "Money in hand", hi: "हाथ में पैसा" },
  usefulForYou: { en: "Useful for you", hi: "काम की चीज़ें" },
  bills: { en: "Bills", hi: "बिल" },
  udhaar: { en: "Udhaar & loans", hi: "उधार और लोन" },
  gullak: { en: "Wish", hi: "गुल्लक" },
  billPhoto: { en: "Bill photo", hi: "फोटो" },
  moreDetails: { en: "More details", hi: "पूरी जानकारी" },
  yourWeek: { en: "Your week", hi: "आपका हफ्ता" },
  moneyLasts: { en: "How long will money last?", hi: "पैसा कितने दिन चलेगा" },
  activity: { en: "Activity", hi: "लेन-देन" },
  isThisRight: { en: "Is this right?", hi: "क्या यह सही है?" },
  yesSave: { en: "Yes, save", hi: "हाँ" },
  no: { en: "No", hi: "नहीं" },
  money: { en: "Money", hi: "पैसा" },
  tools: { en: "Tools", hi: "औज़ार" },
  me: { en: "Me", hi: "मैं" },
  comingMoney: { en: "Coming money", hi: "आने वाला" },
  notMyMoney: { en: "Not my money", hi: "COD" },
  bankSms: { en: "Bank statement", hi: "स्टेटमेंट" },
  group: { en: "Group", hi: "ग्रुप" },
  makeInvoice: { en: "Make invoice", hi: "बिल बनाएं" },
  language: { en: "Language", hi: "भाषा" },
  cashCheck: { en: "Cash count", hi: "गिनती" },
  addByHand: { en: "Write entry", hi: "लिखें" },
  askFlova: { en: "Ask FLOVA", hi: "मदद" },
  tagline: { en: "FLOVA", hi: "हर रुपये की कहानी" },
  slowWeekPotTitle: { en: "Slow-week money", hi: "धीमे हफ्ते का पैसा" },
  stabilityLearning: {
    en: "Log 3 weeks of earnings and FLOVA will learn your normal week.",
    hi: "3 हफ्ते की कमाई दर्ज करें, FLOVA आपका सामान्य हफ्ता सीख लेगा।",
  },
  stabilityNotNow: { en: "Not now", hi: "अभी नहीं" },
  stabilityLeanPrompt: {
    en: "Short this week. Use {amount} of your slow-week money instead of borrowing?",
    hi: "इस हफ्ते कम है। उधार लेने के बजाय धीमे हफ्ते के पैसे में से {amount} इस्तेमाल करें?",
  },
  stabilityUseBtn: { en: "Use {amount}", hi: "{amount} इस्तेमाल करें" },
  stabilityGoodPrompt: {
    en: "Good week! You earned {extra} more than normal. Keep {keep} for a slow week?",
    hi: "अच्छा हफ्ता! आपने सामान्य से {extra} ज़्यादा कमाया। धीमे हफ्ते के लिए {keep} रखें?",
  },
  stabilityKeepBtn: { en: "Keep {amount}", hi: "{amount} रखें" },
  stabilityProgress: {
    en: "Slow-week money {amount} · covers {days} of {goalDays} days",
    hi: "धीमे हफ्ते का पैसा {amount} · {goalDays} में से {days} दिन चलता है",
  },
  stabilitySlideTitle: { en: "Slow-week money", hi: "धीमे हफ्ते का पैसा" },
  stabilityGoodShort: { en: "Good week!", hi: "अच्छा हफ्ता!" },
  stabilityGoodExtra: { en: "{extra} more than your normal week", hi: "आम हफ्ते से {extra} ज़्यादा" },
  stabilityPaidShort: { en: "I paid {name} {amount}", hi: "मैंने {name} को {amount} दिए" },
  stabilityCoverLine: { en: "Covers {days} of {goalDays} days", hi: "{goalDays} में से {days} दिन चलता है" },
  stabilityEmpty: {
    en: "Nothing kept yet. After a good week, keep some here.",
    hi: "अभी कुछ नहीं रखा। अच्छे हफ्ते के बाद यहाँ रखें।",
  },
  safetyGoal: { en: "Safety money goal: {amount}", hi: "सुरक्षा पैसा लक्ष्य: {amount}" },
  safetyGoalDays: { en: "About {days} days of your usual spending.", hi: "आपके आम खर्च के करीब {days} दिन।" },
  safetyKeepPerDay: {
    en: "Keep {amount} each day you earn: ready in about {weeks} weeks.",
    hi: "कमाई वाले हर दिन {amount} रखें: करीब {weeks} हफ्तों में तैयार।",
  },
  safetyKeepGoodDays: {
    en: "Keep a little on good days. FLOVA will suggest how much once it knows your weeks.",
    hi: "अच्छे दिनों में थोड़ा रखें। हफ्ते समझने के बाद FLOVA बताएगा कितना।",
  },
  safetyNeedCosts: {
    en: "Add your daily home and work costs in Profile (put 0 if nothing), or keep logging for 2 weeks. Then FLOVA works out your safety money.",
    hi: "प्रोफ़ाइल में घर और काम का रोज़ का खर्च डालें (कुछ नहीं तो 0), या 2 हफ्ते लिखते रहें। फिर FLOVA सुरक्षा पैसा बताएगा।",
  },
  safetyStartBtn: { en: "Start safety money", hi: "सुरक्षा पैसा शुरू करें" },
  safetyKeptBtn: { en: "I kept {amount} aside", hi: "मैंने {amount} अलग रखे" },
  safetyStarted: { en: "Safety money started. Goal {amount}.", hi: "सुरक्षा पैसा शुरू हुआ। लक्ष्य {amount}।" },
  stabilitySwing: {
    en: "Normal week {normal} · slow week about {slow}",
    hi: "आम हफ्ता {normal} · धीमा हफ्ता करीब {slow}",
  },
  stabilityKeptDone: {
    en: "Kept {amount} in Slow-week money.",
    hi: "धीमे हफ्ते के पैसे में {amount} रखे गए।",
  },
  stabilityUsedDone: {
    en: "Used {amount} from Slow-week money.",
    hi: "धीमे हफ्ते के पैसे से {amount} इस्तेमाल किए गए।",
  },
  stabilityGoodKeepAndDebtPrompt: {
    en: "Good week! You earned {extra} more than normal. Keep {keep} for a slow week, and pay back {repay} to {name}?",
    hi: "अच्छा हफ्ता! आपने सामान्य से {extra} ज़्यादा कमाया। धीमे हफ्ते के लिए {keep} रखें, और {name} को {repay} वापस करें?",
  },
  stabilityGoodDebtOnlyPrompt: {
    en: "Good week! You earned {extra} more than normal. Pay back {repay} to {name}?",
    hi: "अच्छा हफ्ता! आपने सामान्य से {extra} ज़्यादा कमाया। {name} को {repay} वापस करें?",
  },
  stabilityPaidDebtBtn: {
    en: "I paid {amount} to {name}",
    hi: "मैंने {name} को {amount} दिए",
  },
  stabilityConfirmDebtTitle: {
    en: "Record {amount} paid to {name} today? Only do this after you have paid.",
    hi: "आज {name} को {amount} दिए गए दर्ज करें? भुगतान करने के बाद ही ऐसा करें।",
  },
  stabilityRecordBtn: { en: "Record", hi: "दर्ज करें" },
  stabilityCancelBtn: { en: "Cancel", hi: "रद्द करें" },
  stabilityRecordedDebtDone: {
    en: "Recorded {amount} paid to {name}.",
    hi: "{name} को {amount} दिए गए दर्ज हो गए।",
  },
  stabilityMonthLine: {
    en: "This month: took {took} · gave back {gave}",
    hi: "इस महीने: {took} लिया · {gave} लौटाया",
  },
  stabilityStillToGive: {
    en: "Still to give: {amount}",
    hi: "देना है: {amount}",
  },
  stabilityNothingToGive: {
    en: "Nothing left to give back 🎉",
    hi: "किसी को कुछ लौटाना नहीं 🎉",
  },
} as const satisfies Record<string, BiText>;
