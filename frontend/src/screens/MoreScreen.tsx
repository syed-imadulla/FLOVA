// More — every secondary screen, reachable in one tap from the bottom navbar.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSession } from "../auth/useSession";
import { useProfile } from "../profile/useProfile";
import { signOut } from "../services/auth";
import { IconTile, type FlovaTone } from "../ui/flova";
import { L, type BiText } from "../ui/labels";
import { Notice, Screen } from "../ui/kit";
import {
  IconArrowDown,
  IconCalendar,
  IconCamera,
  IconChevronRight,
  IconInsights,
  IconLogout,
  IconMic,
  IconWish,
  IconPencil,
  IconReceipt,
  IconWallet,
  IconUser,
} from "../ui/icons";

interface TileDef {
  to: string;
  tone: FlovaTone;
  label: BiText;
  icon: React.ReactNode;
}

const SECTIONS: Array<{ title: BiText; items: TileDef[] }> = [
  {
    title: L.money,
    items: [
      { to: "/commitments", tone: "terra", label: L.bills, icon: <IconReceipt size={26} /> },
      { to: "/people", tone: "indigo", label: L.udhaar, icon: <IconUser size={26} /> },
      { to: "/payouts", tone: "green", label: L.comingMoney, icon: <IconArrowDown size={26} /> },
      { to: "/wish", tone: "haldi", label: L.gullak, icon: <IconWish size={26} /> },
      { to: "/money", tone: "indigo", label: L.lendBorrow, icon: <IconWallet size={26} /> },
    ],
  },
  {
    title: L.tools,
    items: [
      { to: "/catch", tone: "green", label: L.billPhoto, icon: <IconCamera size={26} /> },
      { to: "/import", tone: "indigo", label: L.bankSms, icon: <IconCalendar size={26} /> },
      { to: "/groups", tone: "terra", label: L.group, icon: <IconInsights size={26} /> },
      { to: "/invoices", tone: "green", label: L.makeInvoice, icon: <IconReceipt size={26} /> },
      { to: "/add", tone: "haldi", label: L.addByHand, icon: <IconPencil size={26} /> },
      { to: "/checkin", tone: "green", label: L.cashCheck, icon: <IconWallet size={26} /> },
    ],
  },
  {
    title: L.me,
    items: [
      { to: "/profile", tone: "haldi", label: { en: "Profile", hi: "" }, icon: <IconUser size={26} /> },
      { to: "/voice", tone: "indigo", label: L.askFlova, icon: <IconMic size={26} /> },
    ],
  },
];

export function MoreScreen() {
  const navigate = useNavigate();
  const { user } = useSession();
  const { profile } = useProfile();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const displayName = profile?.display_name?.trim() || "Your account";
  const initial = (profile?.display_name?.trim() || user?.email || "F").charAt(0).toUpperCase();
  const workLine = profile?.work_profile ? profile.work_profile.replace(/_/g, " ") : user?.email || "";

  return (
    <Screen title="More" subtitle="Every tool in one place">
      {/* Profile card */}
      <Link
        to="/profile"
        className="bg-brand-700 text-white rounded-[24px] p-4 flex items-center gap-3.5 transition-transform active:scale-[0.99]"
      >
        <span className="w-[58px] h-[58px] shrink-0 rounded-full bg-haldi-500 text-[#3B2A06] font-display text-[26px] font-extrabold flex items-center justify-center">
          {initial}
        </span>
        <div className="flex-1 min-w-0 flex flex-col">
          <span className="font-display text-[22px] font-bold leading-[1.15] truncate">{displayName}</span>
          {workLine ? <span className="text-[14px] text-white/85 truncate capitalize">{workLine}</span> : null}
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-[13px] font-semibold shrink-0">
          Edit <IconChevronRight size={16} />
        </span>
      </Link>

      {SECTIONS.map((s) => (
        <section key={s.title.en} className="flex flex-col gap-2">
          <div className="flex items-baseline gap-2 px-1">
            <h2 className="font-display text-[18px] font-bold text-ink">{s.title.en}</h2>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {s.items.map((it) => (
              <IconTile
                key={it.to}
                to={it.to}
                tone={it.tone}
                icon={it.icon}
                name={it.label.en}
              />
            ))}
          </div>
        </section>
      ))}

      <div className="text-center text-[13px] text-ink-muted pt-1">
        {L.tagline.en}
      </div>

      {err ? <Notice tone="danger">{err}</Notice> : null}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            await signOut();
            navigate("/login", { replace: true });
          } catch (e) {
            setErr(e instanceof Error ? e.message : "Could not sign out");
            setBusy(false);
          }
        }}
        className="w-full min-h-[48px] rounded-[18px] bg-white border-[1.5px] border-terra-600/40 flex items-center justify-center gap-2 text-[15px] font-semibold text-terra-600"
      >
        <IconLogout size={18} /> {busy ? "Signing out…" : "Sign out"}
      </button>
    </Screen>
  );
}
