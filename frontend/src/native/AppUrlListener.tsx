import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { App as CapacitorApp, URLOpenListenerEvent } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { getPendingShareToken } from "./sharePlugin";
import { setPendingDeepLink } from "./pendingDeepLink";

/** "in.flova.app://voice?autoRecord=true" -> "/voice?autoRecord=true". Empty when it can't be read. */
export function routeFromAppUrl(urlStr: string): string {
  if (urlStr.includes("://")) return "/" + urlStr.split("://")[1];
  const parsed = new URL(urlStr);
  return parsed.pathname + parsed.search;
}

// The launch URL stays the same for the whole run, so act on it once.
let launchUrlHandled = false;

export function AppUrlListener() {
  const navigate = useNavigate();

  useEffect(() => {
    // 1. Query any initial pending share token held by native plugin on launch
    void getPendingShareToken().then((pendingToken) => {
      if (pendingToken) {
        navigate(`/catch?sharedToken=${encodeURIComponent(pendingToken)}`);
      }
    });

    // 2. Listen for custom flovaShareIntent dispatched from MainActivity
    const handleShare = (event: Event) => {
      const customEvent = event as CustomEvent<{ token: string }>;
      if (customEvent.detail?.token) {
        navigate(`/catch?sharedToken=${encodeURIComponent(customEvent.detail.token)}`);
      }
    };
    window.addEventListener("flovaShareIntent", handleShare);

    if (!Capacitor.isNativePlatform()) {
      return () => {
        window.removeEventListener("flovaShareIntent", handleShare);
      };
    }

    // 3. A widget tap that starts the app cold arrives as the launch URL, not as appUrlOpen.
    if (!launchUrlHandled) {
      launchUrlHandled = true;
      void CapacitorApp.getLaunchUrl()
        .then((launch) => {
          const route = launch?.url ? routeFromAppUrl(launch.url) : "";
          if (route && route !== "/") {
            setPendingDeepLink(route);
            navigate(route);
          }
        })
        .catch((err) => console.error("Failed to read launch URL:", err));
    }

    // 4. Deep links while the app is already running (widgets or links)
    const handle = CapacitorApp.addListener("appUrlOpen", (event: URLOpenListenerEvent) => {
      try {
        const route = routeFromAppUrl(event.url);
        if (route) {
          setPendingDeepLink(route);
          navigate(route);
        }
      } catch (err) {
        console.error("Failed to parse appUrlOpen:", err);
      }
    });

    return () => {
      window.removeEventListener("flovaShareIntent", handleShare);
      void handle.then((h) => h.remove());
    };
  }, [navigate]);

  return null;
}
