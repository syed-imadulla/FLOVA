// Privacy Policy and Terms of Use. Plain words, written for the people who use FLOVA.
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CONTACT_EMAIL, CONTACT_URL, LEGAL_UPDATED, OPERATOR } from "../legal/contact";
import { IS_NATIVE_APP } from "../native/platform";

function Contact() {
  return CONTACT_EMAIL ? (
    <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-brand-700 underline">{CONTACT_EMAIL}</a>
  ) : (
    <a href={CONTACT_URL} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 underline">
      FLOVA on GitHub (Issues)
    </a>
  );
}

function H({ children }: { children: ReactNode }) {
  return <h2 className="font-display text-[19px] font-bold text-ink mt-7 mb-2">{children}</h2>;
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="flova-app min-h-[calc(100dvh-var(--sat))] bg-canvas text-ink font-body">
      <div className="mx-auto max-w-[720px] px-5 pt-5 pb-[calc(var(--sab)+40px)]">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(IS_NATIVE_APP ? "/app" : "/"))}
            className="min-h-[44px] px-4 rounded-full border-[1.5px] border-line bg-white text-[14px] font-semibold text-ink"
          >
            ← Back
          </button>
          <Link to={IS_NATIVE_APP ? "/app" : "/"} className="font-display text-[20px] font-extrabold text-brand-700">FLOVA</Link>
        </div>
        <h1 className="font-display text-[clamp(26px,7vw,34px)] font-extrabold leading-tight mt-6">{title}</h1>
        <p className="mt-1 text-[14px] text-ink-muted">Last updated {LEGAL_UPDATED}</p>
        <div className="mt-4 text-[15.5px] leading-[1.6] text-ink [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:mt-1">
          {children}
        </div>
        <p className="mt-10 text-[14px] text-ink-muted">
          <Link to="/privacy" className="underline">Privacy Policy</Link> · <Link to="/terms" className="underline">Terms of Use</Link>
        </p>
      </div>
    </div>
  );
}

export function PrivacyScreen() {
  return (
    <Shell title="Privacy Policy">
      <p>
        FLOVA is a free app that helps people with irregular income keep track of their money by voice. This page explains what
        we collect, why, who helps us run the app, and how you can see or delete your data. It is run by {OPERATOR}, in India, and
        follows the Digital Personal Data Protection Act, 2023.
      </p>

      <H>What we collect</H>
      <ul>
        <li><b>Account:</b> your email address and name, or the details Google shares when you sign in with Google.</li>
        <li><b>What you tell FLOVA:</b> the income, spending, bills, cash counts, udhaar (and whether its money moved through cash or bank), loans and EMIs (with the loan details you choose to add), moves between your own cash and bank, and wishes you confirm, and your work profile, plus the daily costs FLOVA learns from those entries.</li>
        <li><b>Voice and photos:</b> when you speak or add a bill photo, it is sent to be turned into text. Voice recordings are not kept after that. Bill photos are kept only if you attach them to a record.</li>
        <li><b>Technical:</b> basic logs needed to keep the service safe (for example, limits that stop misuse).</li>
      </ul>
      <p>We do <b>not</b> ask for bank logins, UPI PINs, card numbers or Aadhaar. We do not read your SMS, contacts or other apps.</p>

      <H>Why we use it</H>
      <ul>
        <li>To show your balance, what you can spend today, and how long your money will last.</li>
        <li>To understand what you say or photograph and suggest an entry. <b>AI only suggests; nothing is saved until you confirm.</b></li>
        <li>To keep your account secure.</li>
      </ul>
      <p>
        We do not sell your data, show ads, or use trackers or analytics. Your data is not used to train AI models. The money
        numbers are calculated by fixed rules in the app, not by AI.
      </p>

      <H>Who helps us run FLOVA</H>
      <ul>
        <li><b>Supabase</b> — stores your account and records, protected so only you can read them.</li>
        <li><b>Groq</b> — turns your voice into text, understands what you said, and reads bill photos.</li>
        <li><b>Sarvam AI</b> — reads FLOVA's replies aloud when you ask it to speak.</li>
        <li><b>Google</b> — only if you choose "Sign in with Google".</li>
        <li><b>Vercel</b> — hosts the website and app download.</li>
      </ul>
      <p>They process data only to provide these services to us. Some of them may process data outside India.</p>

      <H>Cookies</H>
      <p>
        FLOVA does not use advertising or tracking cookies. It keeps your sign-in and settings on your own device so you stay
        logged in. That is why there is no cookie banner.
      </p>

      <H>How long we keep it</H>
      <p>
        We keep your records while you have an account. When you delete your account, your records, bill photos and history are
        deleted straight away. Backups held by our database provider are cleared on their normal cycle.
      </p>

      <H>Your rights</H>
      <ul>
        <li><b>See and download your data:</b> Profile → Your data → Download my data.</li>
        <li><b>Correct it:</b> edit or delete any entry in the app, or change your profile.</li>
        <li><b>Delete everything:</b> Profile → Your data → Delete my account.</li>
        <li><b>Withdraw consent</b> at any time by deleting your account.</li>
        <li><b>Complain:</b> contact us below. If you are not satisfied, you can approach the Data Protection Board of India.</li>
      </ul>

      <H>Age</H>
      <p>FLOVA is for people aged 18 or older. If you are under 18, please do not use it.</p>

      <H>Changes</H>
      <p>If we change this policy in a way that matters, we will show it in the app before it applies.</p>

      <H>Contact</H>
      <p>
        For privacy questions, data requests or complaints: <Contact />.
      </p>
    </Shell>
  );
}

export function TermsScreen() {
  return (
    <Shell title="Terms of Use">
      <p>
        These terms apply when you use the FLOVA app or website, run by {OPERATOR}. By creating an account you agree to them and
        to our <Link to="/privacy" className="font-semibold text-brand-700 underline">Privacy Policy</Link>.
      </p>

      <H>Who can use FLOVA</H>
      <p>You must be 18 or older and use FLOVA for your own money records. Keep your login safe; you are responsible for your account.</p>

      <H>What FLOVA is — and is not</H>
      <ul>
        <li>FLOVA is a free tool to record and understand your own income and spending.</li>
        <li>It is <b>not</b> a bank, wallet, lender or payment app. It never moves money.</li>
        <li>It is <b>not</b> financial, tax, legal or investment advice. Tips and forecasts are estimates from your own entries.</li>
        <li>AI can misunderstand speech or photos. Always check a suggested entry before you confirm it.</li>
      </ul>

      <H>Fair use</H>
      <p>
        Do not misuse FLOVA: no attempts to access other people's data, break security, overload the service, or record unlawful
        activity. We may limit or close accounts that do.
      </p>

      <H>Your content</H>
      <p>Your records belong to you. You can download or delete them at any time from Profile → Your data.</p>

      <H>Availability</H>
      <p>
        FLOVA is provided free, as it is. We work to keep it running and accurate, but we cannot promise it will always be
        available or error-free. Keep your own copies of important records. To the extent the law allows, we are not liable for
        losses from relying on FLOVA's estimates.
      </p>

      <H>Changes and ending</H>
      <p>
        We may update these terms; important changes will be shown in the app first. You can stop using FLOVA and delete your
        account at any time.
      </p>

      <H>Law</H>
      <p>These terms are governed by the laws of India.</p>

      <H>Contact</H>
      <p>
        Questions about these terms: <Contact />.
      </p>
    </Shell>
  );
}
