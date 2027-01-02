// Privacy Policy and Terms of Use. Plain words, written for the people who use Flova.
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CONTACT_EMAIL, CONTACT_URL, LEGAL_UPDATED, OPERATOR } from "../legal/contact";
import { IS_NATIVE_APP } from "../native/platform";

function Contact() {
  return CONTACT_EMAIL ? (
    <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-brand-700 underline">{CONTACT_EMAIL}</a>
  ) : (
    <a href={CONTACT_URL} target="_blank" rel="noreferrer" className="font-semibold text-brand-700 underline">
      Flova on GitHub (Issues)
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
          <Link to={IS_NATIVE_APP ? "/app" : "/"} className="font-display text-[20px] font-extrabold text-brand-700">Flova</Link>
        </div>
        <h1 className="font-display text-[clamp(26px,7vw,34px)] font-extrabold leading-tight mt-6">{title}</h1>
        <p className="mt-1 text-[14px] text-ink-muted">Last updated {LEGAL_UPDATED}</p>
        <div className="mt-4 text-[15.5px] leading-[1.6] text-ink [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:mt-1">
          {children}
        </div>
        <p className="mt-10 text-[14px] text-ink-muted">
          <Link to="/privacy" className="underline">Privacy Policy</Link> · <Link to="/terms" className="underline">Terms of Use</Link> ·{" "}
          <Link to="/cookies" className="underline">Cookie Policy</Link> · <Link to="/delete-account" className="underline">Delete your account</Link>
        </p>
      </div>
    </div>
  );
}

export function PrivacyScreen() {
  return (
    <Shell title="Privacy Policy">
      <p>
        Flova is a free app that helps people with irregular income keep track of their money by voice. This page explains what
        we collect, why, who helps us run the app, and how you can see or delete your data. It is run by {OPERATOR}, in India, and
        follows the Digital Personal Data Protection Act, 2023.
      </p>

      <H>What we collect</H>
      <ul>
        <li><b>Account:</b> your email address and name, or the details Google shares when you sign in with Google.</li>
        <li><b>What you tell Flova:</b> the income, spending, bills, cash counts, udhaar (and whether its money moved through cash or bank), loans and EMIs (with the loan details you choose to add), moves between your own cash and bank, and wishes you confirm, and your work profile, plus the daily costs Flova learns from those entries.</li>
        <li><b>Voice and photos:</b> when you speak or add a bill photo, it is sent to be turned into text. Voice recordings are not kept after that. Bill photos are kept only if you attach them to a record.</li>
        <li><b>Technical:</b> basic logs needed to keep the service safe (for example, limits that stop misuse).</li>
        <li><b>Crash reports:</b> if a screen in the app breaks, a short report of what failed (the error, the screen, the app version and phone type) is saved to your account so we can fix it. Amounts, notes, emails and phone numbers are removed first. No outside crash-tracking company is used.</li>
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

      <H>Who helps us run Flova</H>
      <ul>
        <li><b>Supabase</b> — stores your account and records, protected so only you can read them.</li>
        <li><b>Groq</b> — turns your voice into text, understands what you said, and reads bill photos.</li>
        <li><b>Sarvam AI</b> and <b>Bhashini</b> (Government of India) — read Flova's replies and questions aloud. Short questions with no amounts in them are kept as audio so they need not be made again; your answers are never kept.</li>
        <li><b>Google</b> — only if you choose "Sign in with Google".</li>
        <li><b>Vercel</b> — hosts the website and app download.</li>
      </ul>
      <p>They process data only to provide these services to us. Some of them may process data outside India.</p>

      <H>Cookies</H>
      <p>
        Flova does not use advertising, analytics or tracking cookies. It keeps your sign-in and settings on your own device so you
        stay logged in. The website shows a short notice saying so; there is nothing to opt into. Details are in our{" "}
        <Link to="/cookies" className="font-semibold text-brand-700 underline">Cookie Policy</Link>.
      </p>

      <H>How long we keep it</H>
      <p>
        We keep your records while you have an account. Crash reports are kept for 90 days. When you delete your account, your
        records, bill photos, crash reports and history are deleted straight away. Backups held by our database provider are
        cleared on their normal cycle. A deleted entry is removed for good once its few-second "Undo" has passed.
      </p>

      <H>Your rights</H>
      <ul>
        <li><b>See and download your data:</b> Profile → Your data → Download full backup, or download your entries as a spreadsheet.</li>
        <li><b>Correct it:</b> edit or delete any entry in the app, or change your profile.</li>
        <li><b>Delete everything:</b> Profile → Your data → Delete my account. If you can no longer open the app, see{" "}
          <Link to="/delete-account" className="font-semibold text-brand-700 underline">Delete your account</Link>.</li>
        <li><b>Withdraw consent</b> at any time by deleting your account.</li>
        <li><b>Complain:</b> contact us below. If you are not satisfied, you can approach the Data Protection Board of India.</li>
      </ul>

      <H>Age</H>
      <p>Flova is for people aged 18 or older. If you are under 18, please do not use it.</p>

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
        These terms apply when you use the Flova app or website, run by {OPERATOR}. By creating an account you agree to them and
        to our <Link to="/privacy" className="font-semibold text-brand-700 underline">Privacy Policy</Link>.
      </p>

      <H>Who can use Flova</H>
      <p>You must be 18 or older and use Flova for your own money records. Keep your login safe; you are responsible for your account.</p>

      <H>What Flova is — and is not</H>
      <ul>
        <li>Flova is a free tool to record and understand your own income and spending.</li>
        <li>It is <b>not</b> a bank, wallet, lender or payment app. It never moves money.</li>
        <li>It is <b>not</b> financial, tax, legal or investment advice. Tips and forecasts are estimates from your own entries.</li>
        <li>AI can misunderstand speech or photos. Always check a suggested entry before you confirm it.</li>
      </ul>

      <H>Price and payments</H>
      <p>
        Flova is free. There are no purchases, subscriptions or in-app payments, so no payment details are ever asked for and no
        payment company or merchant of record is involved. If that ever changes, we will update these terms and show it in the
        app before anything is charged.
      </p>

      <H>Fair use</H>
      <p>
        Do not misuse Flova: no attempts to access other people's data, break security, overload the service, or record unlawful
        activity. We may limit or close accounts that do.
      </p>

      <H>Your content</H>
      <p>Your records belong to you. You can download or delete them at any time from Profile → Your data.</p>

      <H>Availability</H>
      <p>
        Flova is provided free, as it is. We work to keep it running and accurate, but we cannot promise it will always be
        available or error-free. Keep your own copies of important records. To the extent the law allows, we are not liable for
        losses from relying on Flova's estimates.
      </p>

      <H>Changes and ending</H>
      <p>
        We may update these terms; important changes will be shown in the app first. You can stop using Flova and delete your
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

export function CookiePolicyScreen() {
  return (
    <Shell title="Cookie Policy">
      <p>
        Short version: Flova uses <b>no advertising, analytics or tracking cookies</b>, and nothing follows you to other websites.
        The only things saved in your browser or phone are the ones Flova needs to work.
      </p>

      <H>What is saved on your device</H>
      <ul>
        <li><b>Your sign-in</b> (from Supabase, which runs our accounts), so you stay logged in. Removed when you sign out.</li>
        <li><b>Your settings</b>, such as language, reminders, touch feedback and whether you have seen the website's cookie notice.</li>
        <li><b>Google sign-in</b>, only if you choose it: Google sets its own cookies on its own sign-in page, under Google's policy.</li>
      </ul>
      <p>
        These are kept in your browser's or app's own storage, not in cookies sent to other companies. They are "strictly
        necessary": Flova cannot keep you signed in without them, so the law does not require asking for consent, and there is no
        setting to switch them on or off.
      </p>

      <H>What we do not use</H>
      <ul>
        <li>No Google Analytics, Meta Pixel or any other tracker.</li>
        <li>No advertising cookies and no selling or sharing of browsing data.</li>
        <li>No fingerprinting or tracking across sites.</li>
      </ul>

      <H>How to clear them</H>
      <p>
        Sign out of Flova, or clear this site's data in your browser settings. In the Android app, signing out or clearing the
        app's storage in phone Settings removes them.
      </p>

      <H>Changes</H>
      <p>
        If Flova ever adds anything that is not strictly necessary, we will ask for your consent first and update this page.
      </p>

      <H>Contact</H>
      <p>Questions: <Contact />.</p>
    </Shell>
  );
}

export function DeleteAccountScreen() {
  return (
    <Shell title="Delete your Flova account">
      <p>You can delete your account and everything in it at any time. It is free and takes effect straight away.</p>

      <H>In the app (fastest)</H>
      <ul>
        <li>Open Flova and go to <b>More → Profile</b>.</li>
        <li>Under <b>Your data</b>, tap <b>Download full backup</b> first if you want a copy.</li>
        <li>Tap <b>Delete my account</b>, type DELETE to confirm, and tap the button.</li>
      </ul>

      <H>If you can no longer open the app</H>
      {CONTACT_EMAIL ? (
        <p>
          Write to us at <Contact /> from the email address of your Flova account and ask for your account to be deleted. Do not
          include any money details or passwords. We will confirm the request and delete the account within 30 days, usually much
          sooner.
        </p>
      ) : (
        <p>
          Open a request at <Contact /> titled "Delete my account". Do not post your email address, money details or passwords
          there, since that page is public; we will reply with a private way to confirm it is your account, then delete it within
          30 days, usually much sooner.
        </p>
      )}

      <H>What is deleted</H>
      <ul>
        <li>Your account, profile and sign-in.</li>
        <li>Every income, expense, bill, cash count, udhaar, loan, group, invoice and wish entry.</li>
        <li>Bill photos and crash reports.</li>
      </ul>
      <p>
        Nothing is kept afterwards, except copies in our database provider's own backups, which are cleared on their normal
        cycle. Deletion cannot be undone.
      </p>
    </Shell>
  );
}
