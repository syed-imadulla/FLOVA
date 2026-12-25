// Mutes the phone's notification channel while FLOVA listens, so the speech service's stock
// start/stop beeps do not play (FLOVA plays its own, voice/earcons.ts). The native side never
// touches a channel the person muted themselves, and restores it on stop, on leaving the app and
// on the next launch after a crash.
import { IS_NATIVE_APP } from "./platform";

type Bridge = { quietSystemSounds?: (quiet: boolean) => boolean };
let restoreTimer: ReturnType<typeof setTimeout> | null = null;

export function quietSystemSounds(quiet: boolean, delayMs = 0): void {
  if (!IS_NATIVE_APP) return;
  const bridge = (window as { FlovaSystemUI?: Bridge }).FlovaSystemUI;
  if (!bridge?.quietSystemSounds) return;
  if (restoreTimer) {
    clearTimeout(restoreTimer);
    restoreTimer = null;
  }
  const run = () => {
    try {
      bridge.quietSystemSounds!(quiet);
    } catch {
      // Not allowed on this phone: the stock beeps simply stay.
    }
  };
  // Restoring waits a moment: the service plays its stop beep just after recognition ends.
  if (!quiet && delayMs > 0) restoreTimer = setTimeout(run, delayMs);
  else run();
}
