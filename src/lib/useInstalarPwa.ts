import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function esModoStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const matchStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean(
    (navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return matchStandalone || iosStandalone;
}

export function useInstalarPwa() {
  const [eventoInstalacion, setEventoInstalacion] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [yaInstalada, setYaInstalada] = useState<boolean>(() =>
    esModoStandalone(),
  );
  const [instalando, setInstalando] = useState(false);

  useEffect(() => {
    if (esModoStandalone()) {
      setYaInstalada(true);
      return;
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setEventoInstalacion(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setYaInstalada(true);
      setEventoInstalacion(null);
    };

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;

    const onDisplayModeChange = () => {
      if (esModoStandalone()) {
        setYaInstalada(true);
        setEventoInstalacion(null);
      }
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    mediaQuery?.addEventListener("change", onDisplayModeChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      mediaQuery?.removeEventListener("change", onDisplayModeChange);
    };
  }, []);

  async function instalarApp(): Promise<
    "accepted" | "dismissed" | "unavailable"
  > {
    if (!eventoInstalacion || instalando) return "unavailable";
    setInstalando(true);
    try {
      await eventoInstalacion.prompt();
      const { outcome } = await eventoInstalacion.userChoice;
      if (outcome === "accepted") {
        setEventoInstalacion(null);
      }
      return outcome;
    } finally {
      setInstalando(false);
    }
  }

  return {
    puedeInstalar: !yaInstalada && Boolean(eventoInstalacion),
    instalando,
    instalarApp,
  };
}
