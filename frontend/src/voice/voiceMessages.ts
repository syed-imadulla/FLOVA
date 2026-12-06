// FLOVA Phase E3 | Spoken status lines in the worker's reply language.
// Amounts are formatted from paise with formatINR. Unknown languages fall back to English.

import { formatINR } from "../lib/money";
import type { Paise } from "../types/contracts";

export type DraftKind = "income" | "expense";

function fmtAmount(amountPaise: Paise): string {
  const s = formatINR(amountPaise);
  return s.startsWith("₹") || s.startsWith("−₹") ? s : `₹${s}`;
}

export function confirmOrDiscardLine(lang: string, kind: DraftKind, amountPaise: Paise): string {
  const x = fmtAmount(amountPaise);
  switch (lang) {
    case "hinglish":
      return kind === "income"
        ? `${x} ki kamai. Save karne ke liye "confirm" boliye, nahi to "discard".`
        : `${x} ka kharcha. Save karne ke liye "confirm" boliye, nahi to "discard".`;
    case "hi":
      return kind === "income"
        ? `${x} की कमाई। सेव करने के लिए "कन्फर्म" बोलिए, नहीं तो "रद्द करो"।`
        : `${x} का खर्च। सेव करने के लिए "कन्फर्म" बोलिए, नहीं तो "रद्द करो"।`;
    case "mr":
      return kind === "income"
        ? `${x} ची कमाई. सेव्ह करण्यासाठी "कन्फर्म" म्हणा, नाहीतर "रद्द करा".`
        : `${x} चा खर्च. सेव्ह करण्यासाठी "कन्फर्म" म्हणा, नाहीतर "रद्द करा".`;
    case "kn":
      return kind === "income"
        ? `${x} ಆದಾಯ. ಉಳಿಸಲು "ಹೌದು" ಎನ್ನಿ, ಬೇಡವಾದರೆ "ಬೇಡ" ಎನ್ನಿ.`
        : `${x} ಖರ್ಚು. ಉಳಿಸಲು "ಹೌದು" ಎನ್ನಿ, ಬೇಡವಾದರೆ "ಬೇಡ" ಎನ್ನಿ.`;
    case "te":
      return kind === "income"
        ? `${x} ఆదాయం. సేవ్ చేయడానికి "అవును" అనండి, వద్దంటే "వద్దు" అనండి.`
        : `${x} ఖర్చు. సేవ్ చేయడానికి "అవును" అనండి, వద్దంటే "వద్దు" అనండి.`;
    case "ta":
      return kind === "income"
        ? `${x} வருமானம். சேமிக்க "ஆம்" என்று கூறுங்கள், வேண்டாம் என்றால் "வேண்டாம்" என்று கூறுங்கள்.`
        : `${x} செலவு. சேமிக்க "ஆம்" என்று கூறுங்கள், வேண்டாம் என்றால் "வேண்டாம்" என்று கூறுங்கள்.`;
    case "ml":
      return kind === "income"
        ? `${x} വരുമാനം. സേവ് ചെയ്യാൻ "അതെ" എന്ന് പറയൂ, വേണ്ടെങ്കിൽ "വേണ്ട" എന്ന് പറയൂ.`
        : `${x} ചെലവ്. സേവ് ചെയ്യാൻ "അതെ" എന്ന് പറയൂ, വേണ്ടെങ്കിൽ "വേണ്ട" എന്ന് പറയൂ.`;
    case "gu":
      return kind === "income"
        ? `${x} આવક. સેવ કરવા "કન્ફર્મ" કહો, નહીં તો "રદ કરો" કહો.`
        : `${x} ખર્ચ. સેવ કરવા "કન્ફર્મ" કહો, નહીં તો "રદ કરો" કહો.`;
    case "pa":
      return kind === "income"
        ? `${x} ਕਮਾਈ। ਸੇਵ ਕਰਨ ਲਈ "ਕਨਫਰਮ" ਕਹੋ, ਨਹੀਂ ਤਾਂ "ਰੱਦ ਕਰੋ" ਕਹੋ।`
        : `${x} ਖਰਚਾ। ਸੇਵ ਕਰਨ ਲਈ "ਕਨਫਰਮ" ਕਹੋ, ਨਹੀਂ ਤਾਂ "ਰੱਦ ਕਰੋ" ਕਹੋ।`;
    default:
      return kind === "income"
        ? `Income of ${x}. Say confirm to save it, or discard.`
        : `Expense of ${x}. Say confirm to save it, or discard.`;
  }
}

export function savedLine(lang: string, kind: DraftKind, amountPaise: Paise): string {
  const x = fmtAmount(amountPaise);
  switch (lang) {
    case "hinglish":
      return kind === "income"
        ? `Save ho gaya. ${x} ki kamai record ho gayi.`
        : `Save ho gaya. ${x} ka kharcha record ho gaya.`;
    case "hi":
      return kind === "income"
        ? `सेव हो गया। ${x} की कमाई दर्ज हो गई।`
        : `सेव हो गया। ${x} का खर्च दर्ज हो गया।`;
    case "mr":
      return kind === "income"
        ? `सेव्ह झाले. ${x} च्या कमाईची नोंद झाली.`
        : `सेव्ह झाले. ${x} च्या खर्चाची नोंद झाली.`;
    case "kn":
      return kind === "income"
        ? `ಉಳಿಸಲಾಗಿದೆ. ${x} ಆದಾಯ ದಾಖಲಾಗಿದೆ.`
        : `ಉಳಿಸಲಾಗಿದೆ. ${x} ಖರ್ಚು ದಾಖಲಾಗಿದೆ.`;
    case "te":
      return kind === "income"
        ? `సేవ్ అయింది. ${x} ఆదాయం నమోదైంది.`
        : `సేవ్ అయింది. ${x} ఖర్చు నమోదైంది.`;
    case "ta":
      return kind === "income"
        ? `சேமிக்கப்பட்டது. ${x} வருமானம் பதிவானது.`
        : `சேமிக்கப்பட்டது. ${x} செலவு பதிவானது.`;
    case "ml":
      return kind === "income"
        ? `സേവ് ചെയ്തു. ${x} വരുമാനം രേഖപ്പെടുത്തി.`
        : `സേവ് ചെയ്തു. ${x} ചെലവ് രേഖപ്പെടുത്തി.`;
    case "gu":
      return kind === "income"
        ? `સેવ થયું. ${x} આવક તરીકે નોંધ્યું.`
        : `સેવ થયું. ${x} ખર્ચ તરીકે નોંધ્યું.`;
    case "pa":
      return kind === "income"
        ? `ਸੇਵ ਹੋ ਗਿਆ। ${x} ਕਮਾਈ ਵਜੋਂ ਦਰਜ ਕੀਤਾ।`
        : `ਸੇਵ ਹੋ ਗਿਆ। ${x} ਖਰਚੇ ਵਜੋਂ ਦਰਜ ਕੀਤਾ।`;
    default:
      return kind === "income"
        ? `Saved. ${x} income is recorded.`
        : `Saved. ${x} expense is recorded.`;
  }
}

const CANCELLED_LINES: Record<string, string> = {
  en: "Cancelled. Nothing was saved.",
  hinglish: "Cancel kar diya. Kuch save nahi hua.",
  hi: "रद्द कर दिया। कुछ भी सेव नहीं हुआ।",
  mr: "रद्द केले. काहीही सेव्ह झाले नाही.",
  kn: "ರದ್ದು ಮಾಡಲಾಗಿದೆ. ಏನನ್ನೂ ಉಳಿಸಿಲ್ಲ.",
  te: "రద్దు చేశాను. ఏదీ సేవ్ కాలేదు.",
  ta: "ரத்து செய்யப்பட்டது. எதுவும் சேமிக்கப்படவில்லை.",
  ml: "റദ്ദാക്കി. ഒന്നും സേവ് ചെയ്തിട്ടില്ല.",
  gu: "રદ કર્યું. કંઈ સેવ થયું નથી.",
  pa: "ਰੱਦ ਕਰ ਦਿੱਤਾ। ਕੁਝ ਵੀ ਸੇਵ ਨਹੀਂ ਹੋਇਆ।",
};

export function cancelledLine(lang: string): string {
  return CANCELLED_LINES[lang] ?? CANCELLED_LINES.en;
}

const THANKS_LINES: Record<string, string> = {
  en: "You're welcome! Tap the mic whenever you need me.",
  hinglish: "Aapka swagat hai! Jab bhi zarurat ho, mic dabaiye.",
  hi: "आपका स्वागत है! जब भी ज़रूरत हो, माइक दबाइए।",
  mr: "आपले स्वागत आहे! गरज लागेल तेव्हा माइक दाबा.",
  kn: "ಸಂತೋಷ! ಬೇಕಾದಾಗ ಮೈಕ್ ಒತ್ತಿ.",
  te: "సంతోషం! అవసరమైనప్పుడు మైక్ నొక్కండి.",
  ta: "மகிழ்ச்சி! தேவைப்படும்போது மைக்கை அழுத்துங்கள்.",
  ml: "സന്തോഷം! ആവശ്യമുള്ളപ്പോൾ മൈക്ക് അമർത്തൂ.",
  gu: "આપનું સ્વાગત છે! જરૂર પડે ત્યારે માઇક દબાવો.",
  pa: "ਤੁਹਾਡਾ ਸਵਾਗਤ ਹੈ! ਜਦੋਂ ਵੀ ਲੋੜ ਹੋਵੇ, ਮਾਈਕ ਦਬਾਓ।",
};

const OK_LINES: Record<string, string> = {
  en: "Okay. Tap the mic when you need me.",
  hinglish: "Theek hai. Jab zarurat ho, mic dabaiye.",
  hi: "ठीक है। जब ज़रूरत हो, माइक दबाइए।",
  mr: "ठीक आहे. गरज लागेल तेव्हा माइक दाबा.",
  kn: "ಸರಿ. ಬೇಕಾದಾಗ ಮೈಕ್ ಒತ್ತಿ.",
  te: "సరే. అవసరమైనప్పుడు మైక్ నొక్కండి.",
  ta: "சரி. தேவைப்படும்போது மைக்கை அழுத்துங்கள்.",
  ml: "ശരി. ആവശ്യമുള്ളപ്പോൾ മൈക്ക് അമർത്തൂ.",
  gu: "ઠીક છે. જરૂર પડે ત્યારે માઇક દબાવો.",
  pa: "ਠੀਕ ਹੈ। ਜਦੋਂ ਲੋੜ ਹੋਵੇ, ਮਾਈਕ ਦਬਾਓ।",
};

const BYE_LINES: Record<string, string> = {
  en: "Bye! Tap the mic when you need me.",
  hinglish: "Bye! Jab zarurat ho, mic dabaiye.",
};

/** A short, friendly goodbye after "thank you", "bye", "stop" or "ok". FLOVA does not listen after it. */
export function goodbyeLine(lang: string, kind: "thanks" | "bye" | "stop" | "ok"): string {
  if (kind === "thanks") return THANKS_LINES[lang] ?? THANKS_LINES.en;
  if (kind === "bye") return BYE_LINES[lang] ?? OK_LINES[lang] ?? BYE_LINES.en;
  return OK_LINES[lang] ?? OK_LINES.en;
}
