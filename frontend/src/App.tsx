import { Component, lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from "react-router-dom";
import { AuthProvider } from "./auth/AuthProvider";
import { RedirectIfAuthed } from "./auth/RedirectIfAuthed";
import { RequireAuth } from "./auth/RequireAuth";
import { DataVersionProvider } from "./data/DataVersionProvider";
import { LoginPage } from "./pages/auth/LoginPage";
import { ProfileProvider } from "./profile/ProfileProvider";
import { RequireOnboarded } from "./profile/RequireOnboarded";
import { AppLayout } from "./app/AppLayout";
import { hubPathFromLegacyMoney } from "./owed/udhaarPaths";
import { AdaptiveStatusBar } from "./app/statusBar";
import { AndroidBackButton } from "./native/AndroidBackButton";
import { AppUrlListener } from "./native/AppUrlListener";
import { ReminderListener } from "./native/ReminderListener";
import { APP_START_PATH, IS_NATIVE_APP } from "./native/platform";
import { reportError } from "./services/errorReporter";
import { CookieNotice } from "./components/CookieNotice";
import { Splash } from "./ui/kit";

// Lazy-loaded secondary, public, and feature routes to keep the initial Home/Login bundle lean.
// Home is lazy too, so website visitors do not download the app before signing in. In the app, or
// when a sign-in is already saved, it starts loading right away so Home still opens without a wait.
const loadHome = () => import("./screens/HomeScreen");
const HomeScreen = lazy(() => loadHome().then((m) => ({ default: m.HomeScreen })));
if (IS_NATIVE_APP || hasSavedSignIn()) void loadHome();

function hasSavedSignIn(): boolean {
  try {
    return Object.keys(localStorage).some((k) => k.startsWith("sb-") && k.endsWith("-auth-token"));
  } catch {
    return false;
  }
}
const FlovaLandingPage = lazy(() =>
  import("./components/landing/FlovaLandingPage").then((m) => ({ default: m.FlovaLandingPage }))
);
const NotFoundScreen = lazy(() =>
  import("./screens/NotFoundScreen").then((m) => ({ default: m.NotFoundScreen }))
);
const PrivacyScreen = lazy(() => import("./screens/LegalScreen").then((m) => ({ default: m.PrivacyScreen })));
const TermsScreen = lazy(() => import("./screens/LegalScreen").then((m) => ({ default: m.TermsScreen })));
const CookiePolicyScreen = lazy(() => import("./screens/LegalScreen").then((m) => ({ default: m.CookiePolicyScreen })));
const DeleteAccountScreen = lazy(() => import("./screens/LegalScreen").then((m) => ({ default: m.DeleteAccountScreen })));
const SignupPage = lazy(() =>
  import("./pages/auth/SignupPage").then((m) => ({ default: m.SignupPage }))
);
const ForgotPasswordPage = lazy(() =>
  import("./pages/auth/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import("./pages/auth/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage }))
);
const OnboardingScreen = lazy(() =>
  import("./screens/OnboardingScreen").then((m) => ({ default: m.OnboardingScreen }))
);
const ActivityScreen = lazy(() =>
  import("./screens/ActivityScreen").then((m) => ({ default: m.ActivityScreen }))
);
const VoiceScreen = lazy(() =>
  import("./screens/VoiceScreen").then((m) => ({ default: m.VoiceScreen }))
);
const InsightsScreen = lazy(() =>
  import("./screens/InsightsScreen").then((m) => ({ default: m.InsightsScreen }))
);
const MoreScreen = lazy(() =>
  import("./screens/MoreScreen").then((m) => ({ default: m.MoreScreen }))
);
const VoiceCheckinScreen = lazy(() =>
  import("./screens/VoiceCheckinScreen").then((m) => ({ default: m.VoiceCheckinScreen }))
);
const CheckinScreen = lazy(() =>
  import("./screens/CheckinScreen").then((m) => ({ default: m.CheckinScreen }))
);
const AddScreen = lazy(() =>
  import("./screens/AddScreen").then((m) => ({ default: m.AddScreen }))
);
const CatchScreen = lazy(() =>
  import("./screens/CatchScreen").then((m) => ({ default: m.CatchScreen }))
);
const PayoutsScreen = lazy(() =>
  import("./screens/PayoutsScreen").then((m) => ({ default: m.PayoutsScreen }))
);
const CommitmentsScreen = lazy(() =>
  import("./screens/CommitmentsScreen").then((m) => ({ default: m.CommitmentsScreen }))
);
const WishScreen = lazy(() =>
  import("./screens/WishScreen").then((m) => ({ default: m.WishScreen }))
);
const InvoicesScreen = lazy(() =>
  import("./screens/InvoicesScreen").then((m) => ({ default: m.InvoicesScreen }))
);
const ProfileScreen = lazy(() =>
  import("./screens/ProfileScreen").then((m) => ({ default: m.ProfileScreen }))
);
const PeopleScreen = lazy(() =>
  import("./screens/PeopleScreen").then((m) => ({ default: m.PeopleScreen }))
);
const MoneyScreen = lazy(() =>
  import("./screens/MoneyScreen").then((m) => ({ default: m.MoneyScreen }))
);

/** Udhaar & loans: /people is the one hub (I have to give / I will get); /people?view=all lists everyone. */
function UdhaarHubRoute() {
  const [params] = useSearchParams();
  return params.get("view") === "all" ? <PeopleScreen /> : <MoneyScreen />;
}

/** The old /money ("Lend & borrow") path forwards to the hub, keeping ?mode=, ?personId= and ?settle=. */
function LegacyMoneyRedirect() {
  const { search } = useLocation();
  return <Navigate to={hubPathFromLegacyMoney(search)} replace />;
}
const GroupsScreen = lazy(() =>
  import("./screens/GroupsScreen").then((m) => ({ default: m.GroupsScreen }))
);
const ImportStatementScreen = lazy(() =>
  import("./screens/ImportStatementScreen").then((m) => ({ default: m.ImportStatementScreen }))
);

class RouteErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: Error) {
    void reportError("render", error);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flova-app min-h-[calc(100dvh-var(--sat))] bg-canvas text-ink font-body flex items-center justify-center px-5 pb-[var(--sab)]">
          <div className="w-full max-w-[400px] text-center">
            <div className="mx-auto w-[88px] h-[88px] rounded-full bg-terra-50 flex items-center justify-center font-display text-[40px] font-extrabold text-terra-700" aria-hidden="true">
              !
            </div>
            <h1 className="mt-5 font-display text-[28px] font-extrabold leading-tight">This screen hit a problem</h1>
            <p className="mt-2 text-[16px] leading-[1.5] text-ink-muted">
              Your money records are safe. We have noted the problem so it can be fixed. Try again, or go back home.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 w-full min-h-[52px] rounded-[18px] bg-brand-700 text-white text-[16px] font-semibold"
            >
              Try again
            </button>
            <a
              href={IS_NATIVE_APP ? "/app" : "/"}
              className="mt-2 w-full min-h-[44px] inline-flex items-center justify-center text-[15px] font-semibold text-brand-700"
            >
              Go home
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/** Website: app links (/login, /app, …) lead to the landing page; anything else shows the 404 page. */
const APP_ONLY_PATHS = /^\/(login|signup|forgot-password|onboarding|checkin|app|activity|voice|people|money|groups|insights|more|add|catch|payouts|commitments|invoices|wish|profile|import|bills|dashboard|history|transactions|overview|settings|plan|quick-capture|voice-transcription|catch-receipt|share-target)(\/|$)/;

function WebsiteFallback() {
  const path = typeof window !== "undefined" ? window.location.pathname : "";
  return APP_ONLY_PATHS.test(path) ? <Navigate to="/" replace /> : <NotFoundScreen />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AndroidBackButton />
      <AdaptiveStatusBar />
      <AppUrlListener />
      <ReminderListener />
      {!IS_NATIVE_APP && <CookieNotice />}
      <AuthProvider>
        <ProfileProvider>
          <DataVersionProvider>
            <RouteErrorBoundary>
              <Suspense fallback={<Splash />}>
              <Routes>
                {/* Public */}
                {/* The website is only a landing page with the APK download; the app itself (login, sign-up and
                    every screen) exists only in the Android app, which starts at login (→ /app if signed in). */}
                <Route path="/" element={IS_NATIVE_APP ? <Navigate to={APP_START_PATH} replace /> : <FlovaLandingPage />} />
                {/* Password-reset emails open this page on the website, so it stays on both. */}
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/privacy" element={<PrivacyScreen />} />
                <Route path="/terms" element={<TermsScreen />} />
                <Route path="/cookies" element={<CookiePolicyScreen />} />
                <Route path="/delete-account" element={<DeleteAccountScreen />} />

                {!IS_NATIVE_APP && <Route path="*" element={<WebsiteFallback />} />}

                {IS_NATIVE_APP && (<>
                <Route path="/login" element={<RedirectIfAuthed><LoginPage /></RedirectIfAuthed>} />
                <Route path="/signup" element={<RedirectIfAuthed><SignupPage /></RedirectIfAuthed>} />
                <Route path="/forgot-password" element={<RedirectIfAuthed><ForgotPasswordPage /></RedirectIfAuthed>} />

                {/* Signed in, before onboarding */}
                <Route path="/onboarding" element={<RequireAuth><OnboardingScreen /></RequireAuth>} />
                <Route path="/checkin/voice" element={<RequireAuth><VoiceCheckinScreen /></RequireAuth>} />

                {/* The app: one persistent layout with the bottom navbar; screens swap inside it. */}
                <Route
                  element={
                    <RequireAuth>
                      <RequireOnboarded>
                        <AppLayout />
                      </RequireOnboarded>
                    </RequireAuth>
                  }
                >
                  <Route path="/app" element={<HomeScreen />} />
                  <Route path="/activity" element={<ActivityScreen />} />
                  <Route path="/voice" element={<VoiceScreen />} />
                  <Route path="/people" element={<UdhaarHubRoute />} />
                  <Route path="/people/:personId" element={<PeopleScreen />} />
                  <Route path="/money" element={<LegacyMoneyRedirect />} />
                  <Route path="/groups" element={<GroupsScreen />} />
                  <Route path="/groups/:groupId" element={<GroupsScreen />} />
                  <Route path="/insights" element={<InsightsScreen />} />
                  <Route path="/more" element={<MoreScreen />} />
                  <Route path="/checkin" element={<CheckinScreen />} />
                  <Route path="/add" element={<AddScreen />} />
                  <Route path="/catch" element={<CatchScreen />} />
                  <Route path="/payouts" element={<PayoutsScreen />} />
                  <Route path="/commitments" element={<CommitmentsScreen />} />
                  <Route path="/invoices" element={<InvoicesScreen />} />
                  <Route path="/wish" element={<WishScreen />} />
                  <Route path="/profile" element={<ProfileScreen />} />
                  <Route path="/import" element={<ImportStatementScreen />} />
                </Route>

                {/* Legacy URLs → their single current screen */}
                <Route path="/bills" element={<Navigate to="/invoices" replace />} />
                <Route path="/dashboard" element={<Navigate to="/app" replace />} />
                <Route path="/history" element={<Navigate to="/activity" replace />} />
                <Route path="/transactions" element={<Navigate to="/activity" replace />} />
                <Route path="/overview" element={<Navigate to="/insights" replace />} />
                <Route path="/settings" element={<Navigate to="/profile" replace />} />
                <Route path="/plan" element={<Navigate to="/commitments" replace />} />
                <Route path="/quick-capture" element={<Navigate to="/add" replace />} />
                <Route path="/voice-transcription" element={<Navigate to="/voice" replace />} />
                <Route path="/catch-receipt" element={<Navigate to="/catch" replace />} />
                <Route path="*" element={<NotFoundScreen />} />
                </>)}
              </Routes>
              </Suspense>
            </RouteErrorBoundary>
          </DataVersionProvider>
        </ProfileProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
