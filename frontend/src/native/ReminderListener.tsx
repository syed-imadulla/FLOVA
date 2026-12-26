import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { IS_NATIVE_APP } from "./platform";

export function ReminderListener() {
  const navigate = useNavigate();

  useEffect(() => {
    if (!IS_NATIVE_APP) return;
    // Loaded on demand so the website never downloads the reminder engine.
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void import("../notifications/reminderScheduler").then((m) => {
      if (cancelled) return;
      cleanup = m.registerReminderListeners((route) => navigate(route));
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [navigate]);

  return null;
}
