// =====================================================================
// FLOVA Phase A | Offline answer composer
// Builds a short, plain answer straight from the agents' facts. Used when the
// cloud AI is unreachable or its answer fails the number check. English only
// for now; translations come in a later phase.
// =====================================================================

import { formatINR } from "../../lib/money";
import { potKindInText, potKindOf } from "../../wish/pots";
import type { Period } from "./periodTotals";
import type { AgentReport, Fact } from "./types";

const MAX_SENTENCES = 4;

export function detectPeriod(question: string): Period | null {
  const q = question.toLowerCase();
  if (/\b(today|todays|today's|my day)\b|आज|ಇವತ್ತು|ಇಂದು|ఈరోజు|ఈ రోజు|இன்று|ഇന്ന്|آج/.test(q)) return "today";
  if (/\b(month|monthly)\b|महीने|महीना|ತಿಂಗಳ|నెల|மாத|മാസ|مہینے/.test(q)) return "month";
  if (/\b(week|weekly)\b|हफ्ते|सप्ताह|ವಾರ|వారం|வாரம்|ആഴ്ച|ہفتے/.test(q)) return "week";
  return null;
}

const PERIOD_TEXT: Record<Period, string> = { today: "Today", week: "In the last 7 days", month: "This month" };

function byId(facts: Fact[]): Map<string, Fact> {
  return new Map(facts.map((f) => [f.id, f]));
}

function rs(f: Fact | undefined): string | null {
  // Whole rupees: paise are hard to say and hear.
  return f && f.kind === "money" && f.paise !== undefined ? formatINR(Math.floor(Math.abs(f.paise) / 100) * 100) : null;
}

function moneyFlowSentences(facts: Fact[], period: Period): string[] {
  const m = byId(facts);
  const earned = m.get(`flow.${period}.earned`);
  const spent = m.get(`flow.${period}.total_spent`);
  const kept = m.get(`flow.${period}.kept`);
  const top = m.get(`flow.${period}.top1`);
  if (!earned && !spent) return [];
  const out: string[] = [];
  const intro = PERIOD_TEXT[period];
  if (earned?.paise === 0 && spent?.paise === 0) return [`${intro}, nothing is recorded yet.`];
  out.push(`${intro}, you earned ${rs(earned)} and spent ${rs(spent)}.`);
  const otherIn = m.get(`flow.${period}.other_in`);
  if (otherIn?.paise) out.push(`You also got ${rs(otherIn)} from family or gifts.`);
  if (kept?.paise !== undefined) {
    out.push(kept.paise >= 0 ? `You kept ${rs(kept)}.` : `${rs(kept)} more went out than came in.`);
  }
  if (top?.paise) {
    const cat = top.label.match(/"([^"]+)"/)?.[1] ?? "one thing";
    out.push(`Most went on ${cat}: ${rs(top)}.`);
  }
  return out;
}

function futureSentences(facts: Fact[]): string[] {
  const m = byId(facts);
  const out: string[] = [];
  const name = m.get("future.next1.name")?.text;
  const amt = rs(m.get("future.next1.amount"));
  const days = m.get("future.next1.days_left")?.value;
  if (name && amt && days !== undefined) {
    out.push(days < 0 ? `${name} of ${amt} is already late.` : days === 0 ? `${name} of ${amt} is due today.` : `Next is ${name}: ${amt} in ${days} days.`);
    const daily = rs(m.get("future.next1.daily_aside"));
    const kept = rs(m.get("future.next1.kept_now"));
    if (daily && days > 1) out.push(kept ? `${daily} a day goes into it; ${kept} is already kept aside.` : `Keep ${daily} aside each day to be ready.`);
  }
  const shortDays = m.get("future.short_days_left")?.value;
  const need = rs(m.get("future.short_amount"));
  if (shortDays !== undefined && shortDays >= 0) {
    out.push(need ? `Your money may run short in ${shortDays} days. You need ${need} more.` : `Your money may run short in ${shortDays} days.`);
  } else if (!name) {
    const due7 = m.get("future.due_7d");
    if (due7?.paise) out.push(`${rs(due7)} of bills are due in the next 7 days.`);
  }
  return out;
}

const ASKS_SAVED_RE = /\b(my savings|saved|savings (so far|total))\b|ಉಳಿತಾಯ ಎಷ್ಟು|बचत कितनी|कितना बचाया|పొదుపు ఎంత|சேமிப்பு எவ்வளவு|سیونگ|بچت کتنی/i;

const POTS_RE = /\b(pots?|goals?)\b|गुल्लक|ಹುಂಡಿ|కిడ్డీ/i;

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** The pot the question is about: named directly ("Riya's books"), or by purpose ("school fees"). */
function askedPot(facts: Fact[], question: string): number | null {
  const m = byId(facts);
  const q = question.toLowerCase();
  const wanted = potKindInText(question);
  for (let n = 1; n <= 3; n += 1) {
    const name = m.get(`save.goal${n}.name`)?.text;
    if (!name) break;
    if (q.includes(name.toLowerCase())) return n;
    if (wanted && potKindOf({ title: name }) === wanted) return n;
  }
  return null;
}

function potSentence(facts: Fact[], n: number): string[] {
  const m = byId(facts);
  const name = m.get(`save.goal${n}.name`)?.text;
  if (!name) return [];
  const saved = m.get(`save.goal${n}.saved`);
  const left = m.get(`save.goal${n}.left`);
  const by = m.get(`save.goal${n}.by`)?.date;
  const days = m.get(`save.goal${n}.days_left`)?.value;
  const out: string[] = [];
  if (left?.paise === 0) return [`${name} is ready: ${rs(saved)} saved.`];
  const need = rs(left);
  const when = by && days !== undefined && days >= 0 ? ` by ${shortDate(by)}` : "";
  out.push(saved?.paise ? `For ${name}, you have ${rs(saved)} saved and need ${need} more${when}.` : `For ${name}, you need ${need}${when}.`);
  if (days !== undefined && days < 0) out.push("The date has passed. Change the date or keep aside what you can.");
  const daily = rs(m.get(`save.goal${n}.daily_aside`));
  if (daily) out.push(`Keep ${daily} aside each day.`);
  if (m.get(`save.goal${n}.pace`)) out.push("That is hard at today's pace. Cover essentials first, then keep aside what you can.");
  return out;
}

function savingsSentences(facts: Fact[], question: string): string[] {
  const m = byId(facts);
  const out: string[] = [];
  const pot = askedPot(facts, question);
  if (pot !== null) return potSentence(facts, pot);
  if (POTS_RE.test(question) && m.get("save.goal1.name")) {
    const total = rs(m.get("save.goals.daily_total"));
    const first = potSentence(facts, 1);
    return total ? [...first.slice(0, 1), `For all your pots, keep ${total} aside each day.`] : first;
  }
  const savedFact = m.get("save.goals.saved");
  if (ASKS_SAVED_RE.test(question) && savedFact) {
    const target = rs(m.get("save.goals.target"));
    out.push(savedFact.paise ? `You have saved ${rs(savedFact)}${target ? ` of your ${target} goal` : ""}.` : "You have not saved toward a goal yet.");
  }
  const today = rs(m.get("save.use_today"));
  if (today) out.push(`You can use ${today} today.`);
  const dailyFact = m.get("save.daily_for_shortfall");
  const todayFact = m.get("save.use_today");
  const daily = rs(dailyFact);
  const weekly = rs(m.get("save.suggest_week"));
  if (daily && todayFact?.paise !== undefined && dailyFact!.paise! > todayFact.paise) {
    out.push(`To be ready, you would need ${daily} each day. Cover essentials first, then keep aside what you can.`);
  } else if (daily) out.push(`Keep ${daily} aside each day to be ready.`);
  else if (weekly) out.push(`You can keep ${weekly} aside this week.`);
  else if (m.get("save.suggest_none")) out.push("Cover your essentials first. Saving is not safe this week.");
  if (out.length < 2 && savedFact?.paise && !ASKS_SAVED_RE.test(question)) out.push(`You have saved ${rs(savedFact)} for your goals.`);
  return out;
}

function debtSentences(facts: Fact[]): string[] {
  const m = byId(facts);
  const owe = m.get("debt.you_owe");
  const owed = m.get("debt.owed_to_you");
  const out: string[] = [];
  const person = m.get("debt.owe1.person")?.text;
  const personAmt = rs(m.get("debt.owe1.amount"));
  if (owe?.paise && person && personAmt && personAmt === rs(owe)) out.push(`You have to give back ${rs(owe)} to ${person}.`);
  else if (owe?.paise && person && personAmt) out.push(`You have to give back ${rs(owe)} in total. The most is ${personAmt} to ${person}.`);
  else if (owe?.paise) out.push(`You have to give back ${rs(owe)}.`);
  if (owed?.paise) out.push(`Others have to give you ${rs(owed)}.`);
  if (out.length === 0 && owe) out.push("You don't owe anyone right now.");
  return out;
}

function captureSentences(facts: Fact[]): string[] {
  const n = byId(facts).get("capture.today_count")?.value;
  return n === undefined ? [] : [n === 0 ? "You have not recorded anything today." : `You recorded ${n} entries today.`];
}

export function composeFallbackAnswer(question: string, reports: AgentReport[]): string {
  const period = detectPeriod(question) ?? "week";
  const sentences: string[] = [];
  // Broad questions get one sentence from each agent instead of a long story from the first.
  const overview = reports.length >= 3;
  for (const r of reports) {
    const s =
      r.agent === "money_flow"
        ? moneyFlowSentences(r.facts, period)
        : r.agent === "future"
        ? futureSentences(r.facts)
        : r.agent === "savings"
        ? savingsSentences(r.facts, question)
        : r.agent === "debt_people"
        ? debtSentences(r.facts)
        : captureSentences(r.facts);
    if (s.length > 0) sentences.push(...(overview ? [s[0].split(/(?<=[.!?])\s+/)[0]] : s));
    else if (r.missing[0]) sentences.push(r.missing[0]);
  }
  if (sentences.length === 0) return "I don't have enough of your money details to answer that yet. Tell me what you earned and spent, and do a cash check-in.";
  const flat = sentences.flatMap((x) => x.split(/(?<=[.!?])\s+/)).filter(Boolean);
  return [...new Set(flat)].slice(0, MAX_SENTENCES).join(" ");
}
