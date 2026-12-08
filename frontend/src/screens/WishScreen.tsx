// WISH — one simple goal card: how much saved, how much left, add money. Anything else: ask FLOVA by voice.
import { useEffect, useMemo, useState } from "react";
import { todayLocalISO } from "../data/dates";
import { useFinancialIntelligence } from "../app/useFinancialIntelligence";
import { buildWishIntelligenceModel } from "../app/wishIntelligenceModel";
import { formatINR } from "../lib/money";
import { parseRequiredRupees } from "../profile/parseRupees";
import { addWishContribution, createWishGoal, listWishGoals, updateWishGoalStatus } from "../services/wish";
import type { WishGoal } from "../types/contracts";
import { useWish } from "../wish/useWish";
import type { ContributionCadence } from "../wish/types";
import { Button, Card, Field, MoneyInput, Notice, Screen, Sheet, Skeleton, TextInput } from "../ui/kit";
import type { PotKind } from "../wish/pots";
import { IconMic, IconWish } from "../ui/icons";
import { Link } from "react-router-dom";

export function WishScreen() {
  const { wish, calc, loading, error, create, addSavings, markPurchased, archive } = useWish();
  const { data: intel, loading: intelLoading, reload: reloadIntel } = useFinancialIntelligence({ horizonDays: 7 });
  const [wishGoals, setWishGoals] = useState<WishGoal[]>([]);
  const [addingGoalId, setAddingGoalId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState(false);
  const [goalActionErr, setGoalActionErr] = useState<string | null>(null);

  const reloadGoals = () =>
    listWishGoals()
      .then(setWishGoals)
      .catch(() => setWishGoals([]));

  useEffect(() => {
    void reloadGoals();
  }, [wish?.id, wish?.savedPaise, wish?.status]);

  const model = useMemo(() => {
    return buildWishIntelligenceModel({
      wishGoals,
      localWish: wish,
      safeToSpend: intel?.safeToSpend ?? null,
      todayISO: intel?.todayISO ?? todayLocalISO(),
      simulatedContributionPaise: null,
      simulatedCadence: "weekly",
    });
  }, [wishGoals, wish, intel]);

  const tight = Boolean(intel?.runway.firstShortfallDate) || model.report.hasInsufficientSafeToSpend;
  const primary = model.primaryGoal;
  const primaryInDb = primary ? wishGoals.some((g) => g.id === primary.id) : false;

  // One shape for the hero card, whether the goal is a saved pot or the older on-device wish.
  const hero = primary
    ? {
        title: primary.title,
        savedPaise: primary.savedPaise,
        targetPaise: primary.targetPaise,
        pct: primary.percentCompleted,
        done: primary.isCompleted,
        paused: primary.status === "paused",
        daysLeft: primary.daysRemaining,
        dailyPaise: primary.requiredDailyPaise,
      }
    : wish && calc
      ? {
          title: wish.name,
          savedPaise: calc.savedPaise,
          targetPaise: wish.targetPaise,
          pct: calc.progressPercent,
          done: calc.isCompleted,
          paused: false,
          daysLeft: null as number | null,
          dailyPaise: null as number | null,
        }
      : null;

  async function togglePause(id: string, status: string) {
    setGoalActionErr(null);
    try {
      await updateWishGoalStatus(id, status === "paused" ? "active" : "paused");
      await reloadGoals();
      void reloadIntel();
    } catch (e) {
      setGoalActionErr(e instanceof Error ? e.message : "Could not update");
    }
  }

  return (
    <Screen title="Wish" subtitle="Save for what you want" back="/more">
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {loading || (intelLoading && !intel) ? (
        <Skeleton className="h-[260px]" />
      ) : (!wish && wishGoals.length === 0) || changing ? (
        <WishForm
          onCancel={wish || wishGoals.length > 0 ? () => setChanging(false) : undefined}
          onSave={async (input) => {
            try {
              const created = await createWishGoal({
                title: input.name,
                targetAmountPaise: input.targetPaise,
                category: input.kind,
                targetDate: input.targetDate,
              });
              if (input.initialSavedPaise > 0) {
                await addWishContribution({
                  goalId: created.id,
                  amountPaise: input.initialSavedPaise,
                  note: "Initial saved amount",
                });
              }
              await reloadGoals();
            } catch {
              if (wish) await archive();
              await create(input);
            }
            setChanging(false);
            void reloadIntel();
          }}
        />
      ) : (
        <>
          {hero ? (
            <div className="rounded-[24px] bg-haldi-100 border-[1.5px] border-haldi-200 p-4">
              <div className="flex items-center gap-3">
                <span className="w-14 h-14 shrink-0 rounded-[18px] bg-haldi-500 text-[#3B2A06] flex items-center justify-center">
                  <IconWish size={30} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-[20px] font-bold leading-tight text-ink truncate">{hero.title}</div>
                  <div className="text-[14px] text-ink-muted">
                    {hero.done
                      ? "Done!"
                      : hero.paused
                        ? "Paused"
                        : hero.daysLeft !== null && hero.daysLeft >= 0
                          ? `${hero.daysLeft} ${hero.daysLeft === 1 ? "day" : "days"} left`
                          : "Keep going"}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="font-display tabular-nums text-[36px] font-extrabold leading-none text-ink">{formatINR(hero.savedPaise)}</span>
                <span className="text-[15px] text-ink-muted">of {formatINR(hero.targetPaise)}</span>
              </div>
              <div className="mt-2.5 h-3.5 rounded-full bg-white overflow-hidden" role="img" aria-label={`${hero.pct} percent saved`}>
                <div className="h-full rounded-full bg-brand-700 transition-[width] duration-500" style={{ width: `${Math.max(3, Math.min(100, hero.pct))}%` }} />
              </div>
              {!hero.done && !hero.paused && hero.dailyPaise !== null && hero.dailyPaise > 0 ? (
                <div className="mt-2.5 text-[15px] font-semibold text-brand-800">
                  Keep {formatINR(Math.ceil(hero.dailyPaise / 100) * 100)} a day
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-2.5 mt-3.5">
                {!primaryInDb && calc?.isCompleted ? (
                  <Button
                    onClick={async () => {
                      await markPurchased();
                      void reloadIntel();
                    }}
                  >
                    I bought it!
                  </Button>
                ) : hero.paused && primary ? (
                  <Button onClick={() => void togglePause(primary.id, primary.status)}>Resume</Button>
                ) : !hero.done ? (
                  <Button onClick={() => setAdding(true)}>+ Add money</Button>
                ) : (
                  <Button variant="secondary" onClick={() => setChanging(true)}>+ New wish</Button>
                )}
                <Link
                  to="/voice"
                  className="min-h-[52px] rounded-[18px] bg-white border-[1.5px] border-line flex items-center justify-center gap-2 text-[16px] font-semibold text-ink active:scale-[0.98]"
                >
                  <IconMic size={20} className="text-brand-700" /> Ask FLOVA
                </Link>
              </div>
            </div>
          ) : null}

          {tight && hero && !hero.done ? (
            <div className="rounded-[16px] bg-terra-50 px-3.5 py-3 text-[15px] font-semibold text-terra-800">
              Money is tight. Bills first, wish later.
            </div>
          ) : null}

          {goalActionErr ? <Notice tone="danger">{goalActionErr}</Notice> : null}

          {model.otherGoals.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-baseline gap-2 px-1">
                <h2 className="font-display text-[18px] font-bold text-ink">Other wishes</h2>
              </div>
              {model.otherGoals.map((g) => (
                <div key={g.id} className="bg-white border-[1.5px] border-line rounded-[20px] p-3.5 flex items-center gap-3">
                  <span className="w-11 h-11 shrink-0 rounded-[14px] bg-haldi-100 text-haldi-900 flex items-center justify-center">
                    <IconWish size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-2">
                      <span className="text-[15px] font-semibold text-ink truncate">{g.title}</span>
                      <span className="text-[14px] text-ink-muted shrink-0 tabular-nums">
                        <b className="font-display text-ink">{formatINR(g.savedPaise)}</b> / {formatINR(g.targetPaise)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 rounded-full bg-[#F6EFE2] overflow-hidden">
                      <div className="h-full rounded-full bg-haldi-500" style={{ width: `${Math.max(3, Math.min(100, g.percentCompleted))}%` }} />
                    </div>
                  </div>
                  {g.status === "active" ? (
                    <button
                      type="button"
                      onClick={() => setAddingGoalId(g.id)}
                      aria-label={`Add money to ${g.title}`}
                      className="w-11 h-11 shrink-0 rounded-full bg-brand-700 text-white font-display text-[22px] font-bold flex items-center justify-center active:scale-95"
                    >
                      +
                    </button>
                  ) : g.status === "paused" ? (
                    <button
                      type="button"
                      onClick={() => void togglePause(g.id, g.status)}
                      className="min-h-[44px] px-3 shrink-0 rounded-full border-[1.5px] border-line text-[13px] font-semibold text-ink"
                    >
                      Resume
                    </button>
                  ) : null}
                </div>
              ))}
            </section>
          ) : null}

          {hero && !hero.done ? (
            <Button variant="secondary" onClick={() => setChanging(true)}>
              + New wish
            </Button>
          ) : null}

          {primary && primaryInDb && primary.status === "active" && !primary.isCompleted ? (
            <button
              type="button"
              onClick={() => void togglePause(primary.id, primary.status)}
              className="w-full min-h-[44px] text-[14px] font-semibold text-ink-muted"
            >
              Pause this wish
            </button>
          ) : null}
        </>
      )}

      <Sheet open={adding || addingGoalId !== null} onClose={() => { setAdding(false); setAddingGoalId(null); }} title="Add money">
        {adding || addingGoalId !== null ? (
          <AddSavings
            onSave={async (p) => {
              if (addingGoalId) {
                await addWishContribution({ goalId: addingGoalId, amountPaise: p });
                setAddingGoalId(null);
                await reloadGoals();
              } else {
                const dbGoal = wishGoals.find((g) => g.id === primary?.id);
                if (dbGoal) {
                  await addWishContribution({ goalId: dbGoal.id, amountPaise: p });
                  await reloadGoals();
                } else {
                  await addSavings(p);
                }
                setAdding(false);
              }
              void reloadIntel();
            }}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}

function AddSavings({ onSave }: { onSave: (paise: number) => Promise<void> }) {
  const [amt, setAmt] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <Field label="How much did you keep aside?" error={err}>
        {(id) => <MoneyInput id={id} value={amt} onChange={setAmt} invalid={!!err} autoFocus />}
      </Field>
      <Button
        loading={busy}
        onClick={async () => {
          const r = parseRequiredRupees(amt);
          if (!r.ok) return setErr(r.message);
          setBusy(true);
          try {
            await onSave(r.paise);
          } catch (e) {
            setErr(e instanceof Error ? e.message : "Could not save");
          } finally {
            setBusy(false);
          }
        }}
      >
        Save
      </Button>
    </div>
  );
}

function WishForm({ onSave, onCancel }: { onSave: (i: { name: string; targetPaise: number; initialSavedPaise: number; contributionPaise: number; cadence: ContributionCadence; kind: PotKind; targetDate: string | null }) => Promise<void>; onCancel?: () => void }) {
  const kind: PotKind = "general";
  const [byDate, setByDate] = useState("");
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    const e: Record<string, string> = {};
    const t = parseRequiredRupees(target);
    if (!name.trim()) e.name = "What do you want?";
    if (!t.ok) e.target = t.message;
    if (byDate && byDate < todayLocalISO()) e.byDate = "Pick today or a later day.";
    setErrs(e);
    if (Object.keys(e).length || !t.ok) return;
    setBusy(true);
    try {
      await onSave({ name: name.trim(), targetPaise: t.paise, initialSavedPaise: 0, contributionPaise: 0, cadence: "weekly", kind, targetDate: byDate || null });
    } catch (er) {
      setErrs({ form: er instanceof Error ? er.message : "Could not save" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-center gap-3">
        <span className="w-12 h-12 shrink-0 rounded-[16px] bg-haldi-500 text-[#3B2A06] flex items-center justify-center">
          <IconWish size={26} />
        </span>
        <div>
          <div className="font-display text-[20px] font-bold text-ink leading-tight">New wish</div>
        </div>
      </div>
      <Field label="What do you want?" error={errs.name}>
        {(id) => <TextInput id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Phone, school fees…" invalid={!!errs.name} />}
      </Field>
      <Field label="How much?" error={errs.target}>
        {(id) => <MoneyInput id={id} value={target} onChange={setTarget} invalid={!!errs.target} />}
      </Field>
      <Field label="By when? (optional)" error={errs.byDate}>
        {(id) => (
          <TextInput id={id} type="date" value={byDate} min={todayLocalISO()} onChange={(e) => setByDate(e.target.value)} invalid={!!errs.byDate} />
        )}
      </Field>
      {errs.form ? <Notice tone="danger">{errs.form}</Notice> : null}
      <div className={onCancel ? "grid grid-cols-2 gap-2" : ""}>
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        ) : null}
        <Button onClick={save} loading={busy}>
          Save
        </Button>
      </div>
    </Card>
  );
}
