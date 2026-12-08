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
} as const satisfies Record<string, BiText>;
