import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { NavShell, SideAndBottomNav } from "./components/NavShell";
import { ConsentBanner } from "./components/ConsentBanner";
import { Loader } from "./components/Loader";
import {
  DEFAULT_PREFERENCES,
  getConsentChoice,
  readPreferencesCookie,
  setConsentChoice,
  writePreferencesCookie,
  type UserPreferences
} from "./lib/cookies";
import { createSampleCharacterGrid, SAMPLE_PALETTE, type PixelGrid } from "./lib/sampleCharacter";
import type { ScoreRecipe } from "./lib/scoreEngine";
import {
  getPocket,
  listCreations,
  listStamps,
  saveCreation,
  savePocket,
  saveStamp,
  type PocketState,
  type StampRecord
} from "./lib/storage";
import { fetchMe, type SessionInfo } from "./lib/api";
import type { ControllerPacket, PairChannel, PairRoomCreated } from "./lib/pairing";
import type { CreationRecord } from "./lib/cryptoHash";
import type { ModuleId } from "./generated/tokens";
import { t } from "./i18n";

const ShareBar = lazy(() => import("./components/ShareBar").then((m) => ({ default: m.ShareBar })));
const PairingCard = lazy(() =>
  import("./components/PairingCard").then((m) => ({ default: m.PairingCard }))
);
const SettingsDialog = lazy(() =>
  import("./modules/SettingsDialog").then((m) => ({ default: m.SettingsDialog }))
);

const AtelierView = lazy(() =>
  import("./modules/AtelierView").then((m) => ({ default: m.AtelierView }))
);
const PuppetView = lazy(() =>
  import("./modules/PuppetView").then((m) => ({ default: m.PuppetView }))
);
const ScoreView = lazy(() => import("./modules/ScoreView").then((m) => ({ default: m.ScoreView })));
const SkylineView = lazy(() =>
  import("./modules/SkylineView").then((m) => ({ default: m.SkylineView }))
);
const VaultView = lazy(() => import("./modules/VaultView").then((m) => ({ default: m.VaultView })));
const PairControllerView = lazy(() =>
  import("./modules/PairControllerView").then((m) => ({ default: m.PairControllerView }))
);
const PrivacyView = lazy(() =>
  import("./modules/PrivacyView").then((m) => ({ default: m.PrivacyView }))
);

function prefersReducedMotionOs(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function App() {
  const [route, setRoute] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname || "/atelier" : "/atelier"
  );
  const [prefs, setPrefs] = useState<UserPreferences>(() => ({
    ...DEFAULT_PREFERENCES,
    ...readPreferencesCookie()
  }));
  const [consentBannerVisible, setConsentBannerVisible] = useState(
    () => getConsentChoice() === "unknown"
  );
  const [grid, setGrid] = useState<PixelGrid>(() => createSampleCharacterGrid());
  const [title, setTitle] = useState("Lantern Fox");
  const [palette, setPalette] = useState<string[]>([...SAMPLE_PALETTE]);
  const [scoreRecipe, setScoreRecipe] = useState<ScoreRecipe>(() => ({
    specVersion: "0.1.1",
    seed: 2026,
    palette: [...SAMPLE_PALETTE],
    mood: 48,
    voiceBiasHz: 0,
    mode: "lydian",
    tempoBpm: 103,
    baseOctave: 4,
    harmonicRichness: 0.56
  }));
  const [saveStatus, setSaveStatus] = useState<string>(t("status.savedLocal"));
  const [pocket, setPocket] = useState<PocketState>({ palette: [...SAMPLE_PALETTE] });
  const [stamps, setStamps] = useState<StampRecord[]>([]);
  const [session, setSession] = useState<SessionInfo>({ signedIn: false });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const [sharePayload, setSharePayload] = useState<{
    creation: CreationRecord;
    stillPngBytes: Uint8Array;
    stillDataUrl: string;
  } | null>(null);

  // Pairing host state
  const [pairStatus, setPairStatus] = useState<
    "disconnected" | "connecting" | "waiting" | "paired"
  >("disconnected");
  const [peerLabel, setPeerLabel] = useState<string | null>(null);
  const [pairLatency, setPairLatency] = useState<number | null>(null);
  const [pairedPacket, setPairedPacket] = useState<ControllerPacket | null>(null);
  const hostChannelRef = useRef<PairChannel | null>(null);

  const effectiveReducedMotion = prefs.reducedMotion || prefersReducedMotionOs();

  // Apply theme & reduced-motion attributes on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", prefs.theme);
    }
    root.setAttribute("data-reduced-motion", effectiveReducedMotion ? "true" : "false");
    void import("./lib/telemetry").then(({ setTelemetryOptOut }) =>
      setTelemetryOptOut(prefs.telemetryOptOut)
    );
  }, [prefs, effectiveReducedMotion]);

  // Browser history sync
  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname || "/atelier");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Load local vault & session slightly after first paint so initial hydration stays snappy
  useEffect(() => {
    const timer = setTimeout(() => {
      void (async () => {
        const [existing, p, st, me] = await Promise.all([
          listCreations(),
          getPocket(),
          listStamps(),
          fetchMe()
        ]);
        setPocket(p);
        setStamps(st);
        setSession(me);
        if (existing[0]) {
          const first = existing[0];
          setTitle(first.title);
          if (first.palette.length > 0) setPalette(first.palette);
          const rec = first.recipe as { width?: number; height?: number; pixels?: number[] };
          if (rec.width && rec.height && Array.isArray(rec.pixels)) {
            setGrid({
              width: rec.width,
              height: rec.height,
              data: new Uint8ClampedArray(rec.pixels)
            });
          }
        }
      })();
    }, 60);

    return () => {
      clearTimeout(timer);
      hostChannelRef.current?.close(true);
    };
  }, []);

  const navigate = useCallback((path: string) => {
    if (typeof window !== "undefined" && window.location.pathname !== path) {
      window.history.pushState({}, "", path);
    }
    setRoute(path);
    const mod = path.replace("/", "") as ModuleId;
    if (["atelier", "puppet", "score", "skyline", "vault"].includes(mod)) {
      void import("./lib/telemetry").then(({ recordMetric }) =>
        recordMetric("module", "opened", undefined, mod)
      );
      setPrefs((prev) => {
        const next = { ...prev, lastModule: mod };
        writePreferencesCookie(next);
        return next;
      });
    }
  }, []);

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      writePreferencesCookie(next);
      return next;
    });
  }, []);

  // Autosave creation locally on meaningful change
  const persistCharacterLocally = useCallback(
    async (nextGrid: PixelGrid, nextTitle: string, nextPalette: string[]) => {
      const id = "active-character";
      await saveCreation({
        id,
        kind: "sprite",
        title: nextTitle || "Lantern Fox",
        version: 1,
        schemaVersion: "1.0.0",
        contentHash: "",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        recipe: {
          width: nextGrid.width,
          height: nextGrid.height,
          pixels: Array.from(nextGrid.data)
        },
        palette: nextPalette,
        license: "CC-BY-4.0"
      });
      await savePocket({ ...pocket, characterId: id, palette: nextPalette });
      setPocket((prev) => ({ ...prev, characterId: id, palette: nextPalette }));
      setSaveStatus(session.signedIn ? t("status.synced") : t("status.savedLocal"));
    },
    [pocket, session.signedIn]
  );

  const handleGridChange = useCallback(
    (next: PixelGrid) => {
      setGrid(next);
      void persistCharacterLocally(next, title, palette);
    },
    [persistCharacterLocally, title, palette]
  );

  const handleTitleChange = useCallback(
    (nextTitle: string) => {
      setTitle(nextTitle);
      void persistCharacterLocally(grid, nextTitle, palette);
    },
    [persistCharacterLocally, grid, palette]
  );

  const handleRoomCreated = (room: PairRoomCreated, hostLabel: string) => {
    hostChannelRef.current?.close(true);
    void import("./lib/pairing").then(({ PairChannel: PairChannelCtor }) => {
      const ch = new PairChannelCtor({
        onStatus: (s, label) => {
          setPairStatus(s);
          if (label) setPeerLabel(label);
        },
        onPacket: (pkt) => setPairedPacket(pkt),
        onLatency: (ms) => setPairLatency(ms),
        onError: () => setPairStatus("disconnected")
      });
      hostChannelRef.current = ch;
      ch.connect(room.roomId, "host", room.hostSecret, hostLabel);
    });
  };

  const handleUnpair = () => {
    hostChannelRef.current?.close(true);
    hostChannelRef.current = null;
    setPairStatus("disconnected");
    setPeerLabel(null);
    setPairLatency(null);
    setPairedPacket(null);
  };

  const renderMain = () => {
    if (route.startsWith("/p/")) {
      const code = route.slice(3).split("/")[0] ?? "";
      return <PairControllerView initialCode={code} onNavigate={navigate} />;
    }
    if (route === "/privacy" || route === "/terms") {
      return (
        <PrivacyView
          mode={route === "/terms" ? "terms" : "privacy"}
          telemetryOptOut={prefs.telemetryOptOut}
          onTelemetryOptOutChange={(v) => updatePrefs({ telemetryOptOut: v })}
          onConsentChanged={(choice) => {
            setConsentBannerVisible(false);
            if (choice === "accepted") writePreferencesCookie(prefs);
          }}
          onNavigate={navigate}
        />
      );
    }
    if (route === "/puppet") {
      return (
        <PuppetView
          grid={grid}
          palette={palette}
          title={title}
          saveStatus={saveStatus}
          reducedMotion={effectiveReducedMotion}
          onOpenShare={setSharePayload}
          onNavigate={navigate}
        />
      );
    }
    if (route === "/score") {
      return (
        <ScoreView
          palette={palette}
          title={title}
          saveStatus={saveStatus}
          soundVolume={prefs.soundVolume}
          recipe={scoreRecipe}
          onRecipeChange={setScoreRecipe}
          onOpenShare={setSharePayload}
          onNavigate={navigate}
        />
      );
    }
    if (route === "/skyline") {
      return (
        <SkylineView
          grid={grid}
          palette={palette}
          title={title}
          saveStatus={saveStatus}
          qualityTier={effectiveReducedMotion ? "saver" : prefs.qualityTier}
          onQualityTierChange={(tier) => updatePrefs({ qualityTier: tier })}
          reducedMotion={effectiveReducedMotion}
          soundVolume={prefs.soundVolume}
          pairedPacket={pairedPacket}
          pairedLabel={pairStatus === "paired" ? peerLabel : null}
          onOpenPair={() => setPairOpen(true)}
          onOpenShare={setSharePayload}
          onNavigate={navigate}
        />
      );
    }
    if (route === "/vault") {
      return (
        <VaultView
          saveStatus={saveStatus}
          session={session}
          onSessionChange={setSession}
          onRemixCreation={(c) => {
            setTitle(`${c.title} Remix`);
            if (c.palette.length > 0) setPalette(c.palette);
            const rec = c.recipe as { width?: number; height?: number; pixels?: number[] };
            if (rec.width && rec.height && Array.isArray(rec.pixels)) {
              setGrid({
                width: rec.width,
                height: rec.height,
                data: new Uint8ClampedArray(rec.pixels)
              });
            }
            navigate("/atelier");
          }}
          onOpenShare={setSharePayload}
          onNavigate={navigate}
        />
      );
    }
    return (
      <AtelierView
        grid={grid}
        onGridChange={handleGridChange}
        title={title}
        onTitleChange={handleTitleChange}
        saveStatus={saveStatus}
        pocket={pocket}
        stamps={stamps}
        onSaveStamp={async (name, pal) => {
          const stamp: StampRecord = {
            id: `stamp-${Date.now()}`,
            name,
            kind: "palette",
            data: { palette: pal },
            createdAt: Date.now()
          };
          await saveStamp(stamp);
          setStamps((prev) => [stamp, ...prev]);
          setPalette(pal);
        }}
        onOpenShare={setSharePayload}
        onNavigate={navigate}
      />
    );
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-workspace">
        Skip to studio
      </a>

      <NavShell
        activeRoute={route}
        onNavigate={navigate}
        onOpenPair={() => setPairOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        pairedLabel={pairStatus === "paired" ? peerLabel : null}
        signedInName={session.signedIn ? (session.displayName ?? "Signed in") : null}
      />

      <div className="app-body">
        <SideAndBottomNav activeRoute={route} onNavigate={navigate} />
        <main id="main-workspace" className="app-main">
          <Suspense
            fallback={
              <Loader
                module={
                  route === "/puppet"
                    ? "puppet"
                    : route === "/score"
                      ? "score"
                      : route === "/skyline"
                        ? "skyline"
                        : route === "/vault"
                          ? "vault"
                          : "atelier"
                }
                variant="module"
                reducedMotion={effectiveReducedMotion}
                qualityTier={prefs.qualityTier}
              />
            }
          >
            {renderMain()}
          </Suspense>
        </main>
      </div>

      <ConsentBanner
        visible={consentBannerVisible}
        onAccept={() => {
          setConsentChoice("accepted");
          writePreferencesCookie(prefs);
          setConsentBannerVisible(false);
        }}
        onDecline={() => {
          setConsentChoice("declined");
          setConsentBannerVisible(false);
        }}
        onNavigate={navigate}
      />

      <footer
        className="app-footer"
        style={{ paddingBlockEnd: "calc(84px + env(safe-area-inset-bottom, 0px))" }}
      >
        <span>Emberloom · Built from Duskloom spec 0.1.1 · Local-first PWA</span>
        <nav className="footer-links" aria-label="Legal and credits">
          <a
            href="/privacy"
            onClick={(e) => {
              e.preventDefault();
              navigate("/privacy");
            }}
          >
            Privacy
          </a>
          <a
            href="/terms"
            onClick={(e) => {
              e.preventDefault();
              navigate("/terms");
            }}
          >
            Terms
          </a>
          <a href="https://github.com/maximusmaximus/duskloom" target="_blank" rel="noreferrer">
            Duskloom spec
          </a>
        </nav>
      </footer>

      {settingsOpen ? (
        <Suspense fallback={null}>
          <SettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            onNavigate={navigate}
          />
        </Suspense>
      ) : null}

      {pairOpen ? (
        <Suspense fallback={null}>
          <PairingCard
            open={pairOpen}
            onOpenChange={setPairOpen}
            pairedStatus={pairStatus}
            peerLabel={peerLabel}
            latencyMs={pairLatency}
            turnstileSiteKey={session.turnstileSiteKey}
            turnstileTestMode={session.turnstileTestMode}
            onRoomCreated={handleRoomCreated}
            onUnpair={handleUnpair}
            onNavigate={navigate}
          />
        </Suspense>
      ) : null}

      {sharePayload ? (
        <Suspense fallback={null}>
          <ShareBar
            open={Boolean(sharePayload)}
            onOpenChange={(open) => {
              if (!open) setSharePayload(null);
            }}
            creation={sharePayload.creation}
            stillPngBytes={sharePayload.stillPngBytes}
            stillDataUrl={sharePayload.stillDataUrl}
            session={session}
            onRequestSignIn={() => {
              setSharePayload(null);
              navigate("/vault");
            }}
            onNavigate={navigate}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
