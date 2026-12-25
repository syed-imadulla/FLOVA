// Profile & settings — the inputs the runway engine uses. Empty estimates stay unknown (never 0).
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { paiseToInput } from "../app/moneyText";
import { PAYOUT_LABELS, VARIABILITY_LABELS, WORK_LABELS } from "../app/profileLabels";
import { useDataVersion } from "../data/DataVersionProvider";
import { formatINR, toPaiseOrNull } from "../lib/money";
import { parseOptionalRupees } from "../profile/parseRupees";
import { useProfile } from "../profile/useProfile";
import { IS_NATIVE_APP } from "../native/platform";
import { clampCheckinTime, type ReminderPrefs, type ReminderType } from "../notifications/reminderPlan";
import {
  cancelRemindersOfType,
  checkReminderPermission,
  loadReminderPrefs,
  refreshReminders,
  requestReminderPermission,
  saveReminderPrefs,
} from "../notifications/reminderScheduler";
import { signOut } from "../services/auth";
import { deleteMyAccount, downloadMyData, downloadMyTransactionsCsv } from "../services/privacy";
import { understandWork } from "../services/workUnderstanding";
import { WORK_PROFILES, type IncomeVariability, type PayoutPattern, type WorkProfile } from "../types/contracts";
import { Button, Card, MoneyInput, Notice, Screen, Skeleton, cx } from "../ui/kit";
import { IconLogout, IconMic } from "../ui/icons";
import { haptic, hapticsEnabled, setHapticsEnabled } from "../native/haptics";

export function ProfileScreen() {
  const navigate = useNavigate();
  const { profile, loading, save } = useProfile();
  const { bump } = useDataVersion();
  const [signingOut, setSigningOut] = useState(false);
  const [name, setName] = useState("");
  const [work, setWork] = useState<WorkProfile>("other");
  const [workWords, setWorkWords] = useState("");
  const [workNote, setWorkNote] = useState<string | null>(null);
  const [variability, setVariability] = useState<IncomeVariability>("variable");
  const [payout, setPayout] = useState<PayoutPattern>("weekly");
  const [cod, setCod] = useState(false);
  const [living, setLiving] = useState("");
  const [workCost, setWorkCost] = useState("");
  const [cushion, setCushion] = useState("");
  const [essentialsSource, setEssentialsSource] = useState<"auto" | "mine">("auto");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name ?? "");
    setWork(profile.work_profile);
    setWorkWords(profile.work_description ?? "");
    setVariability(profile.income_variability ?? "variable");
    setPayout(profile.payout_pattern);
    setCod(!!profile.handles_cod);
    setLiving(paiseToInput(toPaiseOrNull(profile.daily_living_estimate)));
    setWorkCost(paiseToInput(toPaiseOrNull(profile.daily_work_estimate)));
    setCushion(paiseToInput(toPaiseOrNull(profile.safe_runway_buffer)));
    setEssentialsSource(profile.essentials_source === "mine" ? "mine" : "auto");
  }, [profile]);

  // Learned from the person's own entries; only present once the learning columns exist.
  const canLearn = !!profile && "essentials_source" in profile;
  const learnedLiving = toPaiseOrNull(profile?.learned_daily_living ?? null);
  const learnedWork = toPaiseOrNull(profile?.learned_daily_work ?? null);
  const learnedReady = learnedLiving !== null || learnedWork !== null;

  /** After the person describes their work, pick the nearest work type (they can still change it). */
  async function readWorkWords() {
    const text = workWords.trim();
    if (!text || text === (profile?.work_description ?? "")) return;
    setWorkNote("Understanding your work…");
    const ai = await understandWork(text, profile?.preferred_language ?? "en");
    if (!ai) {
      setWorkNote("Pick the closest type below.");
      return;
    }
    setWork(ai.category);
    setWorkNote(`FLOVA picked “${WORK_LABELS[ai.category].label}”. Change it below if it's wrong.`);
  }

  async function submit() {
    const l = parseOptionalRupees(living);
    const w = parseOptionalRupees(workCost);
    const c = parseOptionalRupees(cushion);
    const e: Record<string, string> = {};
    if (!l.ok) e.living = l.message;
    if (!w.ok) e.work = w.message;
    if (!c.ok) e.cushion = c.message;
    setErrs(e);
    if (!l.ok || !w.ok || !c.ok) return;
    setSaving(true);
    setMsg(null);
    try {
      await save({
        display_name: name.trim() || null,
        work_profile: work,
        work_description: workWords.trim().slice(0, 80) || null,
        income_variability: variability,
        payout_pattern: payout,
        handles_cod: cod,
        daily_living_estimate: l.paise,
        daily_work_estimate: w.paise,
        safe_runway_buffer: c.paise,
        ...(canLearn ? { essentials_source: essentialsSource } : {}),
      });
      bump();
      setMsg({ tone: "success", text: "Saved" });
    } catch (er) {
      setMsg({ tone: "danger", text: er instanceof Error ? er.message : "Could not save" });
    } finally {
      setSaving(false);
    }
  }

  if (loading && !profile) {
    return (
      <Screen title="Profile" subtitle="You and your work" back="/more">
        <Skeleton className="h-[96px]" />
        <Skeleton className="h-[220px]" />
        <Skeleton className="h-[200px]" />
      </Screen>
    );
  }

  const initial = (name.trim() || "F").charAt(0).toUpperCase();

  return (
    <Screen title="Profile" subtitle="You and your work" back="/more">
      {/* Who you are */}
      <div className="rounded-[24px] bg-brand-700 text-white p-4 flex items-center gap-3.5">
        <span className="w-[58px] h-[58px] shrink-0 rounded-full bg-haldi-500 text-[#3B2A06] font-display text-[26px] font-extrabold flex items-center justify-center">
          {initial}
        </span>
        <div className="flex-1 min-w-0">
          <label htmlFor="profile-name" className="text-[13px] text-white/80">Your name</label>
          <input
            id="profile-name"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            placeholder="Type your name"
            className="block w-full bg-transparent border-b-[1.5px] border-white/40 focus:border-haldi-400 outline-none font-display text-[22px] font-bold text-white placeholder:text-white/50 py-0.5"
          />
        </div>
      </div>

      {/* Work */}
      <Card className="p-4">
        <ProfileHeading en="What work do you do?" />
        <label htmlFor="profile-work" className="mt-2 block text-[13.5px] text-ink-muted">
          In your own words, any work at all
        </label>
        <input
          id="profile-work"
          value={workWords}
          maxLength={80}
          onChange={(e) => { setWorkWords(e.target.value); setWorkNote(null); }}
          onBlur={() => void readWorkWords()}
          placeholder="Like: tailor, mehendi artist, tea stall"
          className="mt-1 w-full min-h-[48px] rounded-[14px] border-[1.5px] border-line bg-white px-3.5 text-[16px] text-ink placeholder:text-ink-faint focus:border-brand-700 outline-none"
        />
        {workNote ? <p className="mt-1.5 text-[13px] text-brand-800" role="status">{workNote}</p> : null}
        <p className="mt-3 text-[13px] font-semibold text-ink-muted">Closest type</p>
        <div className="grid grid-cols-3 gap-2 mt-1.5">
          {WORK_PROFILES.map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={work === w}
              onClick={() => setWork(w)}
              className={cx(
                "min-h-[76px] rounded-[16px] border-[1.5px] px-1.5 py-2 flex flex-col items-center justify-center gap-1 text-center transition-colors",
                work === w ? "border-brand-700 bg-brand-50 text-brand-800" : "border-line bg-white text-ink"
              )}
            >
              <span className="text-[22px] leading-none" aria-hidden="true">{WORK_LABELS[w].icon}</span>
              <span className="text-[12.5px] font-semibold leading-tight">{WORK_LABELS[w].label}</span>
            </button>
          ))}
        </div>
      </Card>

      {/* Pay */}
      <Card className="p-4">
        <ProfileHeading en="How do you get paid?" />
        <ChoicePills
          options={[
            { value: "daily", label: "Every day" },
            { value: "weekly", label: "Every week" },
            { value: "per_job", label: "After each job" },
            { value: "variable", label: "Different times" },
            ...(payout === "milestone" ? [{ value: "milestone", label: PAYOUT_LABELS.milestone }] : []),
          ]}
          value={payout}
          onChange={(v) => setPayout(v as PayoutPattern)}
        />
        <div className="h-5" />
        <ProfileHeading en="Is your income the same every week?" />
        <ChoicePills
          options={[
            { value: "regular", label: "Yes, about the same" },
            { value: "variable", label: "No, it changes" },
            { value: "seasonal", label: "Depends on season" },
            { value: "unpredictable", label: "Hard to say" },
            ...(variability === "intermittent" ? [{ value: "intermittent", label: VARIABILITY_LABELS.intermittent }] : []),
          ]}
          value={variability}
          onChange={(v) => setVariability(v as IncomeVariability)}
        />
        <div className="h-5" />
        <ProfileHeading en="Do you carry cash for customers or a company?" />
        <p className="text-[13px] text-ink-muted mt-0.5">Like cash on delivery. FLOVA keeps it apart from your money.</p>
        <ChoicePills
          options={[
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ]}
          value={cod ? "yes" : "no"}
          onChange={(v) => setCod(v === "yes")}
        />
      </Card>

      {/* Daily spending */}
      <Card className="p-4 space-y-5">
        <AmountQuestion
          question="How much do you spend at home each day?"
          hint="Food, rent, family. Leave empty if unsure: FLOVA learns it from your entries."
          value={living}
          onChange={setLiving}
          error={errs.living}
        />
        <AmountQuestion
          question="How much do you spend on work each day?"
          hint="Fuel, phone, tools."
          value={workCost}
          onChange={setWorkCost}
          error={errs.work}
        />
        {canLearn ? (
          learnedReady ? (
            <div className="rounded-[16px] bg-brand-50 px-3.5 py-3 space-y-2.5">
              <p className="text-[14px] text-ink">
                From your entries{profile?.learned_days ? ` (last ${profile.learned_days} days)` : ""}: about{" "}
                <b className="font-display tabular-nums">{formatINR(learnedLiving ?? 0)}</b> a day at home and{" "}
                <b className="font-display tabular-nums">{formatINR(learnedWork ?? 0)}</b> on work.
              </p>
              <p className="text-[13px] text-ink-muted">Which should FLOVA use for your plans?</p>
              <ChoicePills
                options={[
                  { value: "auto", label: "What FLOVA learned" },
                  { value: "mine", label: "My numbers above" },
                ]}
                value={essentialsSource}
                onChange={(v) => setEssentialsSource(v === "mine" ? "mine" : "auto")}
              />
            </div>
          ) : (
            <p className="text-[13px] text-ink-muted">
              FLOVA is learning from your entries. After 2 weeks it will show what you really spend each day.
            </p>
          )
        ) : null}
        <AmountQuestion
          question="How much do you want to always keep safe?"
          hint="For emergencies. FLOVA warns you before you touch it."
          value={cushion}
          onChange={setCushion}
          error={errs.cushion}
        />
      </Card>

      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <Button onClick={submit} loading={saving}>
        Save
      </Button>

      <button
        type="button"
        onClick={() => navigate("/onboarding?redo=1")}
        className="w-full min-h-[52px] rounded-[18px] bg-brand-700 text-white flex items-center justify-center gap-2 text-[16px] font-bold"
      >
        <IconMic size={18} /> Answer these by voice
      </button>
      {IS_NATIVE_APP ? <RemindersCard /> : null}
      {IS_NATIVE_APP ? <TouchFeedbackCard /> : null}
      <YourData onSignedOut={() => navigate("/login", { replace: true })} />

      <button
        type="button"
        disabled={signingOut}
        onClick={async () => {
          setSigningOut(true);
          try {
            await signOut();
            navigate("/login", { replace: true });
          } catch (e) {
            setMsg({ tone: "danger", text: e instanceof Error ? e.message : "Could not sign out" });
            setSigningOut(false);
          }
        }}
        className="w-full min-h-[48px] rounded-[18px] bg-white border-[1.5px] border-terra-600/40 flex items-center justify-center gap-2 text-[15px] font-semibold text-terra-600"
      >
        <IconLogout size={18} /> {signingOut ? "Signing out…" : "Sign out"}
      </button>
    </Screen>
  );
}

function ProfileHeading({ en }: { en: string }) {
  return <h2 className="font-display text-[18px] font-bold leading-snug text-ink">{en}</h2>;
}

function AmountQuestion({
  question,
  hint,
  value,
  onChange,
  error,
}: {
  question: string;
  hint: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  const id = question.replace(/\W+/g, "-").toLowerCase();
  return (
    <div>
      <label htmlFor={id} className="block font-display text-[18px] font-bold leading-snug text-ink">
        {question}
      </label>
      <p className="text-[13px] text-ink-muted mt-0.5 mb-2">{hint}</p>
      <MoneyInput id={id} value={value} onChange={onChange} invalid={!!error} />
      {error ? <p className="mt-1 text-[13px] font-semibold text-terra-700">{error}</p> : null}
    </div>
  );
}

function ChoicePills({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 mt-2.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "min-h-[44px] rounded-full border-[1.5px] px-3.5 text-[14px] font-semibold transition-colors",
            value === o.value ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-white text-ink"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

type ReminderSwitchKey = "bill" | "checkin" | "lowMoney" | "udhaar" | "owe" | "stability";

function RemindersCard() {
  const [prefs, setPrefs] = useState<ReminderPrefs>(() => loadReminderPrefs());
  const [permState, setPermState] = useState<"granted" | "denied" | "prompt">("prompt");

  useEffect(() => {
    if (!IS_NATIVE_APP) return;
    void checkReminderPermission().then(setPermState);
  }, []);

  const hasPermission = permState === "granted";

  async function enableReminders() {
    const res = await requestReminderPermission();
    setPermState(res);
    if (res === "granted") {
      void refreshReminders();
    }
  }

  async function toggle(key: ReminderSwitchKey, type: ReminderType) {
    if (!hasPermission) {
      const res = await requestReminderPermission();
      setPermState(res);
      if (res !== "granted") return;
      const next: ReminderPrefs = { ...prefs, [key]: true };
      setPrefs(next);
      saveReminderPrefs(next);
      void refreshReminders();
      return;
    }

    const nextVal = !prefs[key];
    const next: ReminderPrefs = { ...prefs, [key]: nextVal };
    setPrefs(next);
    saveReminderPrefs(next);

    if (!nextVal) {
      await cancelRemindersOfType(type);
      return;
    }
    void refreshReminders();
  }

  function updateTime(time: string) {
    const clamped = clampCheckinTime(time || "20:00");
    const next: ReminderPrefs = { ...prefs, checkinTime: clamped };
    setPrefs(next);
    saveReminderPrefs(next);
    if (hasPermission) void refreshReminders();
  }

  const rows: Array<{ key: ReminderSwitchKey; type: ReminderType; label: string; sub: string }> = [
    { key: "bill", type: "bill", label: "Bills due", sub: "2 days before and on the due date" },
    { key: "checkin", type: "checkin", label: "Evening check-in", sub: "Daily nudge if nothing is logged" },
    { key: "lowMoney", type: "low_money", label: "Low money", sub: "When money may run short, at most once in 3 days" },
    { key: "udhaar", type: "udhaar", label: "Money I'll get", sub: "On the expected date" },
    { key: "owe", type: "owe", label: "Money I have to give", sub: "2 days before and on the date" },
    { key: "stability", type: "stability", label: "Slow-week Sunday check", sub: "Sunday 7 PM nudge in a good week" },
  ];

  return (
    <Card className="p-4 space-y-3">
      <ProfileHeading en="Reminders" />
      <p className="text-[13px] text-ink-muted">Reminders are set on this phone only.</p>

      {!hasPermission ? (
        <Button variant="secondary" onClick={() => void enableReminders()}>
          Turn on reminders
        </Button>
      ) : null}

      <div className="divide-y divide-line">
        {rows.map((r) => {
          const on = prefs[r.key] && hasPermission;
          return (
            <div key={r.key} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-ink">{r.label}</p>
                <p className="text-[12px] text-ink-muted">{r.sub}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={r.label}
                onClick={() => void toggle(r.key, r.type)}
                className={cx(
                  "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors",
                  on ? "bg-brand-700" : "bg-line"
                )}
              >
                <span
                  className={cx(
                    "inline-block h-5 w-5 transform rounded-full bg-white transition-transform",
                    on ? "translate-x-6" : "translate-x-1"
                  )}
                />
              </button>
            </div>
          );
        })}
      </div>

      {prefs.checkin && hasPermission ? (
        <div className="space-y-1 pt-1">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="reminder-checkin-time" className="text-[14px] font-semibold text-ink">
              Check-in time
            </label>
            <input
              id="reminder-checkin-time"
              type="time"
              min="07:00"
              max="21:30"
              value={prefs.checkinTime}
              onChange={(e) => updateTime(e.target.value)}
              className="min-h-[40px] rounded-[12px] border-[1.5px] border-line bg-white px-3 text-[14px] font-semibold text-ink tabular-nums"
            />
          </div>
          <p className="text-[12px] text-ink-muted">Between 7am and 9:30pm</p>
        </div>
      ) : null}

      {permState === "denied" ? (
        <Notice tone="warn">
          Notifications are turned off in Android settings. To get reminders, allow notifications for FLOVA in your phone&apos;s Settings → Apps → FLOVA.
        </Notice>
      ) : null}
    </Card>
  );
}

/** Light vibration on taps, saves and the mic. Follows the phone's own touch feedback setting too. */
function TouchFeedbackCard() {
  const [on, setOn] = useState(hapticsEnabled);
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <ProfileHeading en="Touch feedback" />
          <p className="text-[12px] text-ink-muted">A soft tap when you press, save or speak</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Touch feedback"
          data-haptic="none"
          onClick={() => {
            const next = !on;
            setHapticsEnabled(next);
            setOn(next);
            if (next) haptic("toggleOn");
          }}
          className={cx(
            "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors",
            on ? "bg-brand-700" : "bg-line"
          )}
        >
          <span
            className={cx(
              "inline-block h-5 w-5 transform rounded-full bg-white transition-transform",
              on ? "translate-x-6" : "translate-x-1"
            )}
          />
        </button>
      </div>
    </Card>
  );
}

/** Download a copy of everything, or delete the account for good (DPDP Act rights). */
function YourData({ onSignedOut }: { onSignedOut: () => void }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  async function download() {
    setNote(null);
    setDownloading(true);
    try {
      await downloadMyData();
      setNote({ tone: "success", text: "Your data file is ready." });
    } catch (e) {
      setNote({ tone: "danger", text: e instanceof Error ? e.message : "Could not download. Try again." });
    } finally {
      setDownloading(false);
    }
  }

  async function downloadCsv() {
    setNote(null);
    setDownloadingCsv(true);
    try {
      await downloadMyTransactionsCsv();
      setNote({ tone: "success", text: "Your spreadsheet is ready." });
    } catch (e) {
      setNote({ tone: "danger", text: e instanceof Error ? e.message : "Could not download. Try again." });
    } finally {
      setDownloadingCsv(false);
    }
  }

  async function erase() {
    setNote(null);
    setDeleting(true);
    try {
      await deleteMyAccount();
      onSignedOut();
    } catch (e) {
      setNote({ tone: "danger", text: e instanceof Error ? e.message : "Could not delete. Try again." });
      setDeleting(false);
    }
  }

  return (
    <Card className="p-4 space-y-3">
      <ProfileHeading en="Your data" />
      <p className="text-[14px] leading-[1.45] text-ink-muted">
        Your money records belong to you and are saved to your account, so a new phone gets them back when you
        sign in. Keep your own copy any time, or delete everything. Read our{" "}
        <Link to="/privacy" className="font-semibold text-brand-700 underline">Privacy Policy</Link> and{" "}
        <Link to="/terms" className="font-semibold text-brand-700 underline">Terms</Link>.
      </p>
      <button
        type="button"
        onClick={download}
        disabled={downloading}
        className="w-full min-h-[48px] rounded-[16px] bg-brand-50 border-[1.5px] border-brand-700/25 text-[15px] font-semibold text-brand-800 disabled:opacity-60"
      >
        {downloading ? "Preparing your file…" : "Download full backup (JSON)"}
      </button>
      <button
        type="button"
        onClick={downloadCsv}
        disabled={downloadingCsv}
        className="w-full min-h-[48px] rounded-[16px] bg-white border-[1.5px] border-line text-[15px] font-semibold text-ink disabled:opacity-60"
      >
        {downloadingCsv ? "Preparing your spreadsheet…" : "Download entries as a spreadsheet (CSV)"}
      </button>
      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="w-full min-h-[44px] text-[14px] font-semibold text-terra-600 underline"
        >
          Delete my account
        </button>
      ) : (
        <div className="rounded-[16px] border-[1.5px] border-terra-600/40 bg-terra-50 p-3 space-y-2.5">
          <p className="text-[14px] leading-[1.45] text-ink">
            This deletes your account, every transaction, bill, check-in, udhaar record and receipt photo. It cannot be undone.
            Download your data first if you want a copy.
          </p>
          <label htmlFor="delete-confirm" className="block text-[13px] font-semibold text-ink">
            Type DELETE to confirm
          </label>
          <input
            id="delete-confirm"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            className="w-full min-h-[44px] rounded-[12px] border-[1.5px] border-line bg-white px-3 text-[15px] text-ink"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => { setConfirming(false); setTyped(""); }}
              className="flex-1 min-h-[44px] rounded-[12px] bg-white border-[1.5px] border-line text-[14px] font-semibold text-ink"
            >
              Keep my account
            </button>
            <button
              type="button"
              onClick={erase}
              disabled={typed.trim().toUpperCase() !== "DELETE" || deleting}
              className="flex-1 min-h-[44px] rounded-[12px] bg-terra-600 text-white text-[14px] font-bold disabled:opacity-50"
            >
              {deleting ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </div>
      )}
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </Card>
  );
}
