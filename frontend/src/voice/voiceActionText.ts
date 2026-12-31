// =====================================================================
// FLOVA | Follow-up questions in the person's language
// The same question FLOVA asks in English ("When is the rent due?"), in
// Hinglish, Hindi, Kannada, Tamil and Telugu, so a voice conversation stays
// in one language from the first sentence to "yes, save".
// =====================================================================

import { formatINR } from "../lib/money";
import type { ActionField, VoiceAction } from "./voiceActions";

type L = "hinglish" | "hi" | "kn" | "ta" | "te";

function amt(a: VoiceAction): string {
  const p = "amountPaise" in a ? a.amountPaise : null;
  return p ? formatINR(p) : "";
}

function nameOf(a: VoiceAction): string {
  if (a.kind === "bill") return a.title;
  if (a.kind === "wish") return a.title ?? "";
  if (a.kind === "saving") return a.goalTitle ?? "";
  if (a.kind === "udhaar" || a.kind === "repay") return a.person ?? "";
  if (a.kind === "loan") return a.title;
  return "";
}

type Ask = (x: string, n: string, a: VoiceAction) => string;
type Table = Record<string, Ask>;

const TEXT: Record<L, Table> = {
  hinglish: {
    direction: (x) => `${x}: aapne diye ya liye?`,
    person_they: (x) => `${x || "Paise"} kisko diye?`,
    person_you: (x) => `${x || "Paise"} kisse liye?`,
    person_in: () => "Kisne paise wapas diye?",
    person_out: () => "Aapne kisko paise wapas diye?",
    amount_bill: (_x, n) => `${n} kitne ka hai?`,
    amount_wish: (_x, n) => `${n || "Wo"} kitne ka hai?`,
    amount_saving: () => "Kitne bachaye?",
    amount_cash: () => "Abhi haath mein kitna cash hai?",
    amount_they: (_x, n) => `${n || "Unko"} ko kitne diye?`,
    amount_you: (_x, n) => `${n || "Unse"} se kitne liye?`,
    amount_in: (_x, n) => `${n || "Unhone"} ne kitne wapas diye?`,
    amount_out: (_x, n) => `${n || "Unko"} ko kitne wapas diye?`,
    amount_payout: () => "Kitne paise aane wale hain?",
    goalTitle: (x) => `${x || "Ye paise"} kis cheez ke liye bacha rahe ho?`,
    goalTarget: (_x, n) => `${n || "Uske"} liye kul kitne chahiye?`,
    wishTitle: () => "Kis cheez ke liye bachana hai?",
    dueDate: (_x, n) => `${n} kab bharna hai?`,
    wishDate: (_x, n) => `${n || "Wo"} kab tak chahiye?`,
    repeat: (_x, n) => `Kya ${n} har mahine aata hai?`,
    payBack_they: (_x, n) => `${n || "Wo"} kab wapas denge?`,
    payBack_you: (_x, n) => `Aap ${n || "unko"} kab wapas doge?`,
    source: () => "Ye paise kaun dega?",
    expectedDate: () => "Paise kab aayenge?",
    lender: (_x, n) => `${n && n !== "Loan" ? n + " ka loan" : "Loan"} kisne diya? (Bajaj, SBI, koi app…)`,
    kishtCount: () => "Kitni kisht baaki hain?",
    kisht: () => "Har kisht kitne ki hai?",
    nextKisht: () => "Agli kisht kab hai?",
    rateType: () => "Rate flat hai ya reducing? Dealer aksar flat bolte hain, bank reducing.",
    saveIntent: (x) => `${x ? `${x}: ` : ""}pehle se alag rakh diye, ya aage bachana hai?`,
    transferDirection: (x) => `${x ? `${x}: ` : ""}bank se cash nikale (ATM), ya cash bank mein jama kiya?`,
    method_you: (x, n) => `${n || "Unhone"} ${x || "paise"} cash mein diye, ya bank / UPI mein?`,
    method_they: (x) => `${x || "Paise"} cash mein diye, ya bank / UPI se?`,
    method_repay_out: (x, n) => `${n || "Unko"} ${x || "paise"} cash mein wapas diye, ya bank / UPI se?`,
    method_repay_in: (x, n) => `${n || "Unhone"} ${x || "paise"} cash mein lautaye, ya bank / UPI mein?`,
    again_you: (x, n) => `${n || "Unse"} ${x || "ye"} aaj pehle hi save hai. Kya ye naya udhaar hai?`,
    again_they: (x, n) => `${n || "Unko"} ${x || "ye"} dena aaj pehle hi save hai. Kya ye naya hai?`,
    amount_transfer: () => "Kitne paise move kiye?",
  },
  hi: {
    direction: (x) => `${x}: आपने दिए या लिए?`,
    person_they: (x) => `${x || "पैसे"} किसको दिए?`,
    person_you: (x) => `${x || "पैसे"} किससे लिए?`,
    person_in: () => "किसने पैसे वापस दिए?",
    person_out: () => "आपने किसको पैसे वापस दिए?",
    amount_bill: (_x, n) => `${n} कितने का है?`,
    amount_wish: (_x, n) => `${n || "वो"} कितने का है?`,
    amount_saving: () => "कितने बचाए?",
    amount_cash: () => "अभी हाथ में कितना कैश है?",
    amount_they: (_x, n) => `${n || "उन"} को कितने दिए?`,
    amount_you: (_x, n) => `${n || "उन"} से कितने लिए?`,
    amount_in: (_x, n) => `${n || "उन्हों"} ने कितने वापस दिए?`,
    amount_out: (_x, n) => `${n || "उन"} को कितने वापस दिए?`,
    amount_payout: () => "कितने पैसे आने वाले हैं?",
    goalTitle: (x) => `${x || "ये पैसे"} किस चीज़ के लिए बचा रहे हैं?`,
    goalTarget: (_x, n) => `${n || "उस"} के लिए कुल कितने चाहिए?`,
    wishTitle: () => "किस चीज़ के लिए बचाना है?",
    dueDate: (_x, n) => `${n} कब भरना है?`,
    wishDate: (_x, n) => `${n || "वो"} कब तक चाहिए?`,
    repeat: (_x, n) => `क्या ${n} हर महीने आता है?`,
    payBack_they: (_x, n) => `${n || "वो"} कब वापस देंगे?`,
    payBack_you: (_x, n) => `आप ${n || "उन"} को कब वापस देंगे?`,
    source: () => "ये पैसे कौन देगा?",
    expectedDate: () => "पैसे कब आएंगे?",
    lender: (_x, n) => `${n && n !== "Loan" ? n + " का लोन" : "लोन"} किसने दिया? (बजाज, SBI, कोई ऐप…)`,
    kishtCount: () => "कितनी किस्त बाकी हैं?",
    kisht: () => "हर किस्त कितने की है?",
    nextKisht: () => "अगली किस्त कब है?",
    rateType: () => "रेट फ्लैट है या रिड्यूसिंग? डीलर अक्सर फ्लैट कहते हैं, बैंक रिड्यूसिंग।",
    saveIntent: (x) => `${x ? `${x}: ` : ""}पहले से अलग रख दिए, या आगे बचाना है?`,
    transferDirection: (x) => `${x ? `${x}: ` : ""}बैंक से कैश निकाले (ATM), या कैश बैंक में जमा किया?`,
    method_you: (x, n) => `${n || "उन्होंने"} ${x || "पैसे"} कैश में दिए, या बैंक / UPI में?`,
    method_they: (x) => `${x || "पैसे"} कैश में दिए, या बैंक / UPI से?`,
    method_repay_out: (x, n) => `${n || "उन"} को ${x || "पैसे"} कैश में वापस दिए, या बैंक / UPI से?`,
    method_repay_in: (x, n) => `${n || "उन्होंने"} ${x || "पैसे"} कैश में लौटाए, या बैंक / UPI में?`,
    again_you: (x, n) => `${n || "उन"} से ${x || "यह"} आज पहले ही सेव है। क्या यह नया उधार है?`,
    again_they: (x, n) => `${n || "उन"} को ${x || "यह"} देना आज पहले ही सेव है। क्या यह नया है?`,
    amount_transfer: () => "कितने पैसे निकाले या जमा किए?",
  },
  kn: {
    direction: (x) => `${x}: ನೀವು ಕೊಟ್ಟಿದ್ದಾ, ತಗೊಂಡಿದ್ದಾ?`,
    person_they: (x) => `${x || "ಹಣ"} ಯಾರಿಗೆ ಕೊಟ್ಟಿರಿ?`,
    person_you: (x) => `${x || "ಹಣ"} ಯಾರಿಂದ ತಗೊಂಡಿರಿ?`,
    person_in: () => "ಯಾರು ಹಣ ವಾಪಸ್ ಕೊಟ್ಟರು?",
    person_out: () => "ಯಾರಿಗೆ ಹಣ ವಾಪಸ್ ಕೊಟ್ಟಿರಿ?",
    amount_bill: (_x, n) => `${n} ಎಷ್ಟು?`,
    amount_wish: (_x, n) => `${n || "ಅದರ"} ಬೆಲೆ ಎಷ್ಟು?`,
    amount_saving: () => "ಎಷ್ಟು ಉಳಿಸಿದ್ರಿ?",
    amount_cash: () => "ಈಗ ಕೈಯಲ್ಲಿ ಎಷ್ಟು ಕ್ಯಾಶ್ ಇದೆ?",
    amount_they: (_x, n) => `${n || "ಅವರಿ"}ಗೆ ಎಷ್ಟು ಕೊಟ್ಟಿರಿ?`,
    amount_you: (_x, n) => `${n || "ಅವರ"} ಇಂದ ಎಷ್ಟು ತಗೊಂಡಿರಿ?`,
    amount_in: (_x, n) => `${n || "ಅವರು"} ಎಷ್ಟು ವಾಪಸ್ ಕೊಟ್ಟರು?`,
    amount_out: (_x, n) => `${n || "ಅವರಿ"}ಗೆ ಎಷ್ಟು ವಾಪಸ್ ಕೊಟ್ಟಿರಿ?`,
    amount_payout: () => "ಎಷ್ಟು ಹಣ ಬರಬೇಕು?",
    goalTitle: (x) => `${x || "ಈ ಹಣ"} ಯಾವುದಕ್ಕಾಗಿ ಉಳಿಸುತ್ತಿದ್ದೀರಿ?`,
    goalTarget: (_x, n) => `${n || "ಅದಕ್ಕೆ"} ಒಟ್ಟು ಎಷ್ಟು ಬೇಕು?`,
    wishTitle: () => "ಯಾವುದಕ್ಕಾಗಿ ಉಳಿಸಬೇಕು?",
    dueDate: (_x, n) => `${n} ಯಾವಾಗ ಕಟ್ಟಬೇಕು?`,
    wishDate: (_x, n) => `${n || "ಅದು"} ಯಾವಾಗದೊಳಗೆ ಬೇಕು?`,
    repeat: (_x, n) => `${n} ಪ್ರತಿ ತಿಂಗಳು ಬರುತ್ತಾ?`,
    payBack_they: (_x, n) => `${n || "ಅವರು"} ಯಾವಾಗ ವಾಪಸ್ ಕೊಡ್ತಾರೆ?`,
    payBack_you: (_x, n) => `${n || "ಅವರಿ"}ಗೆ ಯಾವಾಗ ವಾಪಸ್ ಕೊಡ್ತೀರಿ?`,
    source: () => "ಈ ಹಣ ಯಾರು ಕೊಡ್ತಾರೆ?",
    expectedDate: () => "ಹಣ ಯಾವಾಗ ಬರುತ್ತೆ?",
    lender: () => "ಸಾಲ ಯಾರು ಕೊಟ್ಟರು? (ಬಜಾಜ್, SBI, ಆ್ಯಪ್…)",
    kishtCount: () => "ಇನ್ನೂ ಎಷ್ಟು ಕಂತುಗಳು ಬಾಕಿ ಇವೆ?",
    kisht: () => "ಪ್ರತಿ ಕಂತು ಎಷ್ಟು?",
    nextKisht: () => "ಮುಂದಿನ ಕಂತು ಯಾವಾಗ?",
    rateType: () => "ಬಡ್ಡಿ ಫ್ಲಾಟ್ ಅಥವಾ ರಿಡ್ಯೂಸಿಂಗ್? ಡೀಲರ್ ಸಾಮಾನ್ಯವಾಗಿ ಫ್ಲಾಟ್, ಬ್ಯಾಂಕ್ ರಿಡ್ಯೂಸಿಂಗ್.",
    saveIntent: (x) => `${x ? `${x}: ` : ""}ಈಗಾಗಲೇ ಉಳಿಸಿದ್ದೀರಾ, ಅಥವಾ ಮುಂದೆ ಉಳಿಸಬೇಕಾ?`,
    transferDirection: (x) => `${x ? `${x}: ` : ""}ಬ್ಯಾಂಕಿನಿಂದ ಕ್ಯಾಶ್ ತೆಗೆದ್ರಾ (ATM), ಅಥವಾ ಕ್ಯಾಶ್ ಬ್ಯಾಂಕಿಗೆ ಜಮಾ ಮಾಡಿದ್ರಾ?`,
    method_you: (x, n) => `${n || "ಅವರು"} ${x || "ಹಣ"} ಕ್ಯಾಶ್ ಆಗಿ ಕೊಟ್ರಾ, ಅಥವಾ ಬ್ಯಾಂಕ್ / UPI ಗೆ?`,
    method_they: (x) => `${x || "ಹಣ"} ಕ್ಯಾಶ್ ಆಗಿ ಕೊಟ್ರಾ, ಅಥವಾ ಬ್ಯಾಂಕ್ / UPI ಇಂದ?`,
    method_repay_out: (x, n) => `${n || "ಅವರಿ"}ಗೆ ${x || "ಹಣ"} ಕ್ಯಾಶ್ ಆಗಿ ವಾಪಸ್ ಕೊಟ್ರಾ, ಅಥವಾ ಬ್ಯಾಂಕ್ / UPI ಇಂದ?`,
    method_repay_in: (x, n) => `${n || "ಅವರು"} ${x || "ಹಣ"} ಕ್ಯಾಶ್ ಆಗಿ ವಾಪಸ್ ಕೊಟ್ರಾ, ಅಥವಾ ಬ್ಯಾಂಕ್ / UPI ಗೆ?`,
    again_you: (x, n) => `${n || "ಅವರಿಂದ"} ${x || "ಇದು"} ಇವತ್ತು ಈಗಾಗಲೇ ಉಳಿಸಿದೆ. ಇದು ಹೊಸ ಸಾಲವಾ?`,
    again_they: (x, n) => `${n || "ಅವರಿಗೆ"} ${x || "ಇದು"} ಕೊಟ್ಟಿದ್ದು ಇವತ್ತು ಈಗಾಗಲೇ ಉಳಿಸಿದೆ. ಇದು ಹೊಸದಾ?`,
    amount_transfer: () => "ಎಷ್ಟು ಹಣ ತೆಗೆದ್ರಿ ಅಥವಾ ಜಮಾ ಮಾಡಿದ್ರಿ?",
  },
  ta: {
    direction: (x) => `${x}: நீங்கள் கொடுத்தீர்களா, வாங்கினீர்களா?`,
    person_they: (x) => `${x || "பணம்"} யாருக்கு கொடுத்தீர்கள்?`,
    person_you: (x) => `${x || "பணம்"} யாரிடம் வாங்கினீர்கள்?`,
    person_in: () => "யார் பணத்தை திருப்பி கொடுத்தார்?",
    person_out: () => "யாருக்கு பணத்தை திருப்பி கொடுத்தீர்கள்?",
    amount_bill: (_x, n) => `${n} எவ்வளவு?`,
    amount_wish: (_x, n) => `${n || "அதன்"} விலை எவ்வளவு?`,
    amount_saving: () => "எவ்வளவு சேமித்தீர்கள்?",
    amount_cash: () => "இப்போது கையில் எவ்வளவு பணம் இருக்கிறது?",
    amount_they: (_x, n) => `${n || "அவருக்கு"} எவ்வளவு கொடுத்தீர்கள்?`,
    amount_you: (_x, n) => `${n || "அவரிடம்"} எவ்வளவு வாங்கினீர்கள்?`,
    amount_in: (_x, n) => `${n || "அவர்"} எவ்வளவு திருப்பி கொடுத்தார்?`,
    amount_out: (_x, n) => `${n || "அவருக்கு"} எவ்வளவு திருப்பி கொடுத்தீர்கள்?`,
    amount_payout: () => "எவ்வளவு பணம் வர வேண்டும்?",
    goalTitle: (x) => `${x || "இந்த பணம்"} எதற்காக சேமிக்கிறீர்கள்?`,
    goalTarget: (_x, n) => `${n || "அதற்கு"} மொத்தம் எவ்வளவு வேண்டும்?`,
    wishTitle: () => "எதற்காக சேமிக்க வேண்டும்?",
    dueDate: (_x, n) => `${n} எப்போது கட்ட வேண்டும்?`,
    wishDate: (_x, n) => `${n || "அது"} எப்போதுக்குள் வேண்டும்?`,
    repeat: (_x, n) => `${n} ஒவ்வொரு மாதமும் வருமா?`,
    payBack_they: (_x, n) => `${n || "அவர்"} எப்போது திருப்பி தருவார்?`,
    payBack_you: (_x, n) => `${n || "அவருக்கு"} எப்போது திருப்பி தருவீர்கள்?`,
    source: () => "இந்த பணத்தை யார் தருவார்?",
    expectedDate: () => "பணம் எப்போது வரும்?",
    lender: () => "கடன் யார் கொடுத்தார்கள்? (பஜாஜ், SBI, ஆப்…)",
    kishtCount: () => "இன்னும் எத்தனை தவணைகள் உள்ளன?",
    kisht: () => "ஒவ்வொரு தவணையும் எவ்வளவு?",
    nextKisht: () => "அடுத்த தவணை எப்போது?",
    rateType: () => "வட்டி பிளாட்டா ரிடியூசிங்கா? டீலர்கள் பொதுவாக பிளாட், வங்கி ரிடியூசிங்.",
    saveIntent: (x) => `${x ? `${x}: ` : ""}ஏற்கனவே சேமித்துவிட்டீர்களா, அல்லது இனிமேல் சேமிக்க வேண்டுமா?`,
    transferDirection: (x) => `${x ? `${x}: ` : ""}வங்கியிலிருந்து கேஷ் எடுத்தீர்களா (ATM), அல்லது கேஷை வங்கியில் போட்டீர்களா?`,
    method_you: (x, n) => `${n || "அவர்"} ${x || "பணம்"} கேஷாக தந்தாரா, அல்லது வங்கி / UPI-க்கா?`,
    method_they: (x) => `${x || "பணம்"} கேஷாக தந்தீர்களா, அல்லது வங்கி / UPI-யிலிருந்தா?`,
    method_repay_out: (x, n) => `${n || "அவருக்கு"} ${x || "பணம்"} கேஷாக திருப்பி தந்தீர்களா, அல்லது வங்கி / UPI-யிலிருந்தா?`,
    method_repay_in: (x, n) => `${n || "அவர்"} ${x || "பணம்"} கேஷாக திருப்பி தந்தாரா, அல்லது வங்கி / UPI-க்கா?`,
    again_you: (x, n) => `${n || "அவரிடம்"} ${x || "இது"} இன்று ஏற்கனவே சேமிக்கப்பட்டது. இது புதிய கடனா?`,
    again_they: (x, n) => `${n || "அவருக்கு"} ${x || "இது"} கொடுத்தது இன்று ஏற்கனவே சேமிக்கப்பட்டது. இது புதியதா?`,
    amount_transfer: () => "எவ்வளவு பணம் எடுத்தீர்கள் அல்லது போட்டீர்கள்?",
  },
  te: {
    direction: (x) => `${x}: మీరు ఇచ్చారా, తీసుకున్నారా?`,
    person_they: (x) => `${x || "డబ్బు"} ఎవరికి ఇచ్చారు?`,
    person_you: (x) => `${x || "డబ్బు"} ఎవరి దగ్గర తీసుకున్నారు?`,
    person_in: () => "ఎవరు డబ్బు తిరిగి ఇచ్చారు?",
    person_out: () => "ఎవరికి డబ్బు తిరిగి ఇచ్చారు?",
    amount_bill: (_x, n) => `${n} ఎంత?`,
    amount_wish: (_x, n) => `${n || "దాని"} ధర ఎంత?`,
    amount_saving: () => "ఎంత దాచారు?",
    amount_cash: () => "ఇప్పుడు చేతిలో ఎంత క్యాష్ ఉంది?",
    amount_they: (_x, n) => `${n || "వారి"}కి ఎంత ఇచ్చారు?`,
    amount_you: (_x, n) => `${n || "వారి"} దగ్గర ఎంత తీసుకున్నారు?`,
    amount_in: (_x, n) => `${n || "వారు"} ఎంత తిరిగి ఇచ్చారు?`,
    amount_out: (_x, n) => `${n || "వారి"}కి ఎంత తిరిగి ఇచ్చారు?`,
    amount_payout: () => "ఎంత డబ్బు రావాలి?",
    goalTitle: (x) => `${x || "ఈ డబ్బు"} దేనికోసం దాస్తున్నారు?`,
    goalTarget: (_x, n) => `${n || "దాని"}కి మొత్తం ఎంత కావాలి?`,
    wishTitle: () => "దేనికోసం దాచాలి?",
    dueDate: (_x, n) => `${n} ఎప్పుడు కట్టాలి?`,
    wishDate: (_x, n) => `${n || "అది"} ఎప్పటిలోగా కావాలి?`,
    repeat: (_x, n) => `${n} ప్రతి నెలా వస్తుందా?`,
    payBack_they: (_x, n) => `${n || "వారు"} ఎప్పుడు తిరిగి ఇస్తారు?`,
    payBack_you: (_x, n) => `${n || "వారి"}కి ఎప్పుడు తిరిగి ఇస్తారు?`,
    source: () => "ఈ డబ్బు ఎవరు ఇస్తారు?",
    expectedDate: () => "డబ్బు ఎప్పుడు వస్తుంది?",
    lender: () => "లోన్ ఎవరు ఇచ్చారు? (బజాజ్, SBI, యాప్…)",
    kishtCount: () => "ఇంకా ఎన్ని వాయిదాలు మిగిలి ఉన్నాయి?",
    kisht: () => "ప్రతి వాయిదా ఎంత?",
    nextKisht: () => "తదుపరి వాయిదా ఎప్పుడు?",
    rateType: () => "వడ్డీ ఫ్లాట్ ఆ రెడ్యూసింగ్ ఆ? డీలర్లు సాధారణంగా ఫ్లాట్, బ్యాంక్ రెడ్యూసింగ్.",
    saveIntent: (x) => `${x ? `${x}: ` : ""}ఇప్పటికే దాచారా, లేక ఇకపై దాచాలా?`,
    transferDirection: (x) => `${x ? `${x}: ` : ""}బ్యాంక్ నుంచి క్యాష్ తీశారా (ATM), లేక క్యాష్ బ్యాంక్‌లో వేశారా?`,
    method_you: (x, n) => `${n || "వారు"} ${x || "డబ్బు"} క్యాష్‌గా ఇచ్చారా, లేక బ్యాంక్ / UPI కి?`,
    method_they: (x) => `${x || "డబ్బు"} క్యాష్‌గా ఇచ్చారా, లేక బ్యాంక్ / UPI నుంచి?`,
    method_repay_out: (x, n) => `${n || "వారి"}కి ${x || "డబ్బు"} క్యాష్‌గా తిరిగి ఇచ్చారా, లేక బ్యాంక్ / UPI నుంచి?`,
    method_repay_in: (x, n) => `${n || "వారు"} ${x || "డబ్బు"} క్యాష్‌గా తిరిగి ఇచ్చారా, లేక బ్యాంక్ / UPI కి?`,
    again_you: (x, n) => `${n || "వారి"} నుంచి ${x || "ఇది"} ఈరోజు ఇప్పటికే సేవ్ అయింది. ఇది కొత్త అప్పా?`,
    again_they: (x, n) => `${n || "వారి"}కి ${x || "ఇది"} ఇచ్చింది ఈరోజు ఇప్పటికే సేవ్ అయింది. ఇది కొత్తదా?`,
    amount_transfer: () => "ఎంత డబ్బు తీశారు లేదా వేశారు?",
  },
};

function keyFor(a: VoiceAction, field: ActionField): string {
  const side = (u: "they" | "you" | "in" | "out") => u;
  switch (field) {
    case "person":
      if (a.kind === "udhaar") return `person_${side(a.direction === "you_owe" ? "you" : "they")}`;
      if (a.kind === "repay") return `person_${side(a.direction === "repayment_out" ? "out" : "in")}`;
      return "person_they";
    case "amount":
      if (a.kind === "udhaar") return a.direction === "you_owe" ? "amount_you" : "amount_they";
      if (a.kind === "repay") return a.direction === "repayment_out" ? "amount_out" : "amount_in";
      return `amount_${a.kind}`;
    case "payBackDate":
      return a.kind === "udhaar" && a.direction === "you_owe" ? "payBack_you" : "payBack_they";
    case "udhaarAgain":
      return a.kind === "udhaar" && a.direction === "they_owe" ? "again_they" : "again_you";
    case "udhaarMethod":
      if (a.kind === "repay") return a.direction === "repayment_out" ? "method_repay_out" : "method_repay_in";
      return a.kind === "udhaar" && a.direction === "they_owe" ? "method_they" : "method_you";
    default:
      return field;
  }
}

/** The question in the person's language, or null for English (the caller keeps its English line). */
export function localActionQuestion(lang: string, a: VoiceAction, field: ActionField): string | null {
  const table = TEXT[lang as L];
  if (!table) return null;
  const ask = table[keyFor(a, field)];
  return ask ? ask(amt(a), nameOf(a), a) : null;
}

/** "Say yes to save" for one or several entries, in the person's language; null for English. */
export function localConfirmLine(lang: string, count: number, summary: string): string | null {
  switch (lang) {
    case "hinglish":
      return count === 1 ? `${summary}. Save karne ke liye "haan" boliye, ya "nahi".` : `Maine ${count} cheezein suni. Sab save karne ke liye "haan" boliye, ya "nahi".`;
    case "hi":
      return count === 1 ? `${summary}. सेव करने के लिए "हाँ" बोलिए, या "नहीं"।` : `मैंने ${count} चीज़ें सुनीं। सब सेव करने के लिए "हाँ" बोलिए, या "नहीं"।`;
    case "kn":
      return count === 1 ? `${summary}. ಉಳಿಸಲು "ಹೌದು" ಎನ್ನಿ, ಬೇಡವಾದರೆ "ಬೇಡ".` : `ನಾನು ${count} ವಿಷಯಗಳನ್ನು ಕೇಳಿದೆ. ಎಲ್ಲವನ್ನೂ ಉಳಿಸಲು "ಹೌದು" ಎನ್ನಿ, ಬೇಡವಾದರೆ "ಬೇಡ".`;
    case "ta":
      return count === 1 ? `${summary}. சேமிக்க "ஆமாம்" சொல்லுங்கள், வேண்டாம் என்றால் "வேண்டாம்".` : `நான் ${count} விஷயங்களைக் கேட்டேன். எல்லாவற்றையும் சேமிக்க "ஆமாம்" சொல்லுங்கள், வேண்டாம் என்றால் "வேண்டாம்".`;
    case "te":
      return count === 1 ? `${summary}. సేవ్ చేయడానికి "అవును" అనండి, వద్దంటే "వద్దు".` : `నేను ${count} విషయాలు విన్నాను. అన్నీ సేవ్ చేయడానికి "అవును" అనండి, వద్దంటే "వద్దు".`;
    default:
      return null;
  }
}

/** "I did not get that" before asking again, in the person's language. */
export function localRetryPrefix(lang: string): string {
  switch (lang) {
    case "hinglish":
      return "Sorry, samajh nahi aaya. ";
    case "hi":
      return "माफ़ कीजिए, समझ नहीं आया। ";
    case "kn":
      return "ಕ್ಷಮಿಸಿ, ಅರ್ಥ ಆಗಲಿಲ್ಲ. ";
    case "ta":
      return "மன்னிக்கவும், புரியவில்லை. ";
    case "te":
      return "క్షమించండి, అర్థం కాలేదు. ";
    case "ml":
      return "ക്ഷമിക്കണം, മനസ്സിലായില്ല. ";
    default:
      return "Sorry, I did not get that. ";
  }
}

/** "How many rupees?" in the person's language, for a missing amount asked again. */
export function localAmountQuestion(lang: string): string {
  switch (lang) {
    case "hinglish":
      return "Kitne rupaye the? Jaise 150.";
    case "hi":
      return "कितने रुपये थे? जैसे 150।";
    case "kn":
      return "ಎಷ್ಟು ರೂಪಾಯಿ? ಉದಾಹರಣೆಗೆ 150.";
    case "ta":
      return "எத்தனை ரூபாய்? உதாரணமாக 150.";
    case "te":
      return "ఎన్ని రూపాయలు? ఉదాహరణకు 150.";
    case "ml":
      return "എത്ര രൂപ? ഉദാഹരണത്തിന് 150.";
    default:
      return "How many rupees was it? For example, 150.";
  }
}
