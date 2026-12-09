import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { IS_NATIVE_APP } from "./platform";
import { registerReminderListeners } from "../notifications/reminderScheduler";

export function ReminderListener() {
  const navigate = useNavigate();

  useEffect(() => {
    if (!IS_NATIVE_APP) return;
    return registerReminderListeners((route) => navigate(route));
  }, [navigate]);

  return null;
}
