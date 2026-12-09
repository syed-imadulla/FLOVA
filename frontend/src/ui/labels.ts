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
  udhaar: { en: "Udhaar", hi: "उधार" },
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
  group: { en: "Group", hi: "टीम" },
  makeInvoice: { en: "Make invoice", hi: "बिल बनाएं" },
  language: { en: "Language", hi: "भाषा" },
  cashCheck: { en: "Cash count", hi: "गिनती" },
  lendBorrow: { en: "Lend & borrow", hi: "लेना-देना" },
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
    en: "Slow-week money {amount} · covers {days} of 7 days",
    hi: "धीमे हफ्ते का पैसा {amount} · 7 में से {days} दिन चलता है",
  },
  stabilityKeptDone: {
    en: "Kept {amount} in Slow-week money.",
    hi: "धीमे हफ्ते के पैसे में {amount} रखे गए।",
  },
  stabilityUsedDone: {
    en: "Used {amount} from Slow-week money.",
    hi: "धीमे हफ्ते के पैसे से {amount} इस्तेमाल किए गए।",
  },
} as const satisfies Record<string, BiText>;
