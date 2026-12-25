import React, { useEffect, useRef, useState, useCallback } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Eye, User } from 'lucide-react';
import { CampusScene } from './engine/CampusScene';
import {
  CAMPUS_LOCATIONS,
  CampusLocation,
  FloorId,
  FULL_TOUR_SEQUENCE,
  GuideQuestion,
  Vec3Tuple,
} from './data/campusLocations';
import type { PlayerPose } from './engine/FirstPersonController';
import { BitmapNavMap } from './components/BitmapNavMap';
import { CampusGuideCard } from './components/CampusGuideCard';
import { LoadingOverlay } from './components/LoadingOverlay';
import {
  InteractionModal,
  InteractionPrompt,
  InteractionPromptBadge,
} from './components/InteractionModal';
import { MobileControls } from './components/MobileControls';
import { LiftPanel, LiftHUDState } from './components/LiftPanel';
import { TimeOfDayBar, TimePreset } from './components/TimeOfDayBar';

const INITIAL_POSE: PlayerPose = {
  x: 0,
  y: 0,
  z: 61.2,
  yaw: 0,
  pitch: 0,
  floor: 'G',
  moving: false,
  sprinting: false,
  seated: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CampusScene | null>(null);

  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('Initializing 3D engine…');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pose, setPose] = useState<PlayerPose>(INITIAL_POSE);
  const [selectedFloor, setSelectedFloor] = useState<FloorId>('G');
  const [manualFloorLock, setManualFloorLock] = useState(false);

  const [currentLocation, setCurrentLocation] = useState<CampusLocation>(CAMPUS_LOCATIONS.main_gate);
  const [activeTarget, setActiveTarget] = useState<CampusLocation | null>(null);
  const [activePath, setActivePath] = useState<Vec3Tuple[]>([]);
  const [teacherState, setTeacherState] = useState<'idle' | 'guiding' | 'waiting'>('idle');

  const [interactionPrompt, setInteractionPrompt] = useState<InteractionPrompt | null>(null);
  const [activeModal, setActiveModal] = useState<InteractionPrompt | null>(null);

  const [tourActive, setTourActive] = useState(false);
  const [tourIndex, setTourIndex] = useState(0);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [gyroEnabled, setGyroEnabled] = useState(false);
  const [autoFollow, setAutoFollow] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);
  const [guideCollapsed, setGuideCollapsed] = useState(false);
  const [liftState, setLiftState] = useState<LiftHUDState | null>(null);
  const [viewMode, setViewMode] = useState<'fpp' | 'tpp'>('fpp');
  const [timePreset, setTimePreset] = useState<TimePreset>('auto');
  const [resolvedTime, setResolvedTime] = useState<Exclude<TimePreset, 'auto'>>(() => {
    const hr = new Date().getHours();
    if (hr >= 5 && hr < 11) return 'morning';
    if (hr >= 11 && hr < 16) return 'noon';
    if (hr >= 16 && hr < 20) return 'evening';
    return 'night';
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new CampusScene(container, {
      onProgress: (pct, msg) => {
        setProgress(pct);
        setStatus(msg);
      },
      onReady: () => {
        setTimeout(() => setLoading(false), 320);
      },
      onError: (msg) => {
        setLoadError(msg);
      },
      onPoseUpdate: (nextPose) => {
        setPose(nextPose);
        if (!manualFloorLock) {
          setSelectedFloor((prev) => (prev !== nextPose.floor ? nextPose.floor : prev));
        }
      },
      onArrive: (loc) => {
        setCurrentLocation(loc);
        setActiveTarget(loc);
        setSelectedFloor(loc.floor);
        setManualFloorLock(false);
        setActivePath([]);
        // Reappear and expand the collapsible message box upon reaching destination!
        setGuideDismissed(false);
        setGuideCollapsed(false);
        engine.audio.speak(loc.description);
      },
      onTeacherState: (st) => {
        setTeacherState(st);
      },
      onInteractionPrompt: (prompt) => {
        setInteractionPrompt(prompt);
      },
      onAutoFollowChange: (enabled) => {
        setAutoFollow(enabled);
      },
      onLiftState: (st) => {
        setLiftState(st);
      },
    });

    sceneRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') {
        const next = engine.audio.toggle();
        setAudioEnabled(next);
      } else if (e.code === 'KeyE') {
        setActiveModal((prev) => {
          if (prev) return null;
          const opened = engine.triggerInteraction();
          return opened;
        });
      } else if (e.code === 'Escape') {
        setActiveModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engine.dispose();
      sceneRef.current = null;
    };
  }, []);

  const navigateToLocation = useCallback((locationId: string) => {
    const target = CAMPUS_LOCATIONS[locationId];
    const engine = sceneRef.current;
    if (!target || !engine) return;

    setManualFloorLock(false);
    setCurrentLocation(target);
    setActiveTarget(target);
    setSelectedFloor(target.floor);
    setActiveModal(null);
    setGuideDismissed(false);
    setGuideCollapsed(false);
    engine.navigateTo(locationId);
    setActivePath(engine.getActivePath());
    engine.audio.speak(`Follow me! Walk along the golden path to ${target.name}.`);
  }, []);

  const handleToggleAutoFollow = useCallback(() => {
    const engine = sceneRef.current;
    if (!engine) return;
    setAutoFollow((prev) => {
      const next = !prev;
      engine.setAutoFollow(next);
      // If turning Auto ON while standing idle, start following the guided tour right away!
      if (next && !engine.hasActiveRoute()) {
        setTourActive(true);
        setTourIndex(0);
        const startStop = FULL_TOUR_SEQUENCE[0];
        const target = CAMPUS_LOCATIONS[startStop];
        if (target) {
          setManualFloorLock(false);
          setCurrentLocation(target);
          setActiveTarget(target);
          setSelectedFloor(target.floor);
          setActiveModal(null);
          engine.navigateTo(startStop);
          setActivePath(engine.getActivePath());
          engine.audio.speak(`Auto-follow enabled! Guiding you to ${target.name}.`);
        }
      }
      return next;
    });
  }, []);

  const handleQuestionClick = useCallback(
    (q: GuideQuestion) => {
      if (q.action === 'tour') {
        setTourActive(true);
        setTourIndex(0);
        navigateToLocation(FULL_TOUR_SEQUENCE[0]);
        return;
      }
      setTourActive(false);
      navigateToLocation(q.targetId);
    },
    [navigateToLocation]
  );

  const handleToggleAudio = useCallback(() => {
    const engine = sceneRef.current;
    if (!engine) return;
    const next = engine.audio.toggle();
    setAudioEnabled(next);
    if (next && teacherState === 'idle') {
      engine.audio.speak(currentLocation.description);
    }
  }, [currentLocation.description, teacherState]);

  const handleTimePreset = useCallback((preset: TimePreset) => {
    setTimePreset(preset);
    const engine = sceneRef.current;
    if (engine) {
      const next = engine.applyTimeOfDay(preset);
      setResolvedTime(next);
    }
  }, []);

  const handleToggleGyro = useCallback(async () => {
    const engine = sceneRef.current;
    if (!engine) return;
    const ok = await engine.toggleGyro();
    setGyroEnabled(ok);
  }, []);

  const handleToggleViewMode = useCallback(() => {
    const engine = sceneRef.current;
    if (!engine) return;
    const next = engine.toggleViewMode();
    setViewMode(next);
  }, []);

  const handleInteract = useCallback(() => {
    const engine = sceneRef.current;
    if (!engine) return;
    const opened = engine.triggerInteraction();
    if (opened) {
      setActiveModal(opened);
    }
  }, []);

  // Sync holding-book animation on both player & teacher whenever Library Book reader is open!
  useEffect(() => {
    sceneRef.current?.setReadingBook(activeModal?.kind === 'book');
  }, [activeModal]);

  const handleNextTourStop = useCallback(() => {
    const nextIdx = tourIndex + 1;
    if (nextIdx >= FULL_TOUR_SEQUENCE.length) {
      setTourActive(false);
      navigateToLocation('main_gate');
      return;
    }
    setTourIndex(nextIdx);
    navigateToLocation(FULL_TOUR_SEQUENCE[nextIdx]);
  }, [tourIndex, navigateToLocation]);

  const handleBackToGate = useCallback(() => {
    setTourActive(false);
    navigateToLocation('main_gate');
  }, [navigateToLocation]);

  const handleFloorChange = useCallback((floor: FloorId) => {
    setSelectedFloor(floor);
    setManualFloorLock(true);
  }, []);

  const handleCanvasDoubleClick = () => {
    sceneRef.current?.requestPointerLock();
  };

  return (
    <div className="app-shell">
      <div
        ref={mountRef}
        className="viewport-canvas"
        onDoubleClick={handleCanvasDoubleClick}
      />

      {/* Subtle cinematic vignette & filmic contrast overlay */}
      <div className="cinematic-vignette" aria-hidden="true" />

      {!loading && (
        <>
          <BitmapNavMap
            pose={pose}
            selectedFloor={selectedFloor}
            onFloorChange={handleFloorChange}
            activeTarget={activeTarget}
            activePath={activePath}
            onSelectLocation={(id) => {
              setTourActive(false);
              navigateToLocation(id);
            }}
          />

          <CampusGuideCard
            location={currentLocation}
            teacherState={teacherState}
            tourActive={tourActive}
            tourIndex={tourIndex}
            tourLength={FULL_TOUR_SEQUENCE.length}
            audioEnabled={audioEnabled}
            autoFollow={autoFollow}
            dismissed={guideDismissed}
            collapsed={guideCollapsed}
            onToggleAudio={handleToggleAudio}
            onToggleAutoFollow={handleToggleAutoFollow}
            onDismiss={() => setGuideDismissed(true)}
            onRestore={() => {
              setGuideDismissed(false);
              setGuideCollapsed(false);
            }}
            onToggleCollapsed={() => setGuideCollapsed((c) => !c)}
            onQuestionClick={handleQuestionClick}
            onNextTourStop={handleNextTourStop}
            onBackToGate={handleBackToGate}
          />

          <button
            type="button"
            className={`view-toggle-btn ${viewMode === 'tpp' ? 'active' : ''}`}
            onClick={handleToggleViewMode}
            title={viewMode === 'fpp' ? 'Switch to Third-Person (TPP) camera' : 'Switch to First-Person (FPP) camera'}
          >
            {viewMode === 'fpp' ? <Eye size={13} /> : <User size={13} />}
            <span>{viewMode === 'fpp' ? 'FPP' : 'TPP'}</span>
          </button>

          <TimeOfDayBar
            value={timePreset}
            resolved={resolvedTime}
            onChange={handleTimePreset}
          />

          <MobileControls
            gyroEnabled={gyroEnabled}
            onToggleGyro={handleToggleGyro}
            onMoveVector={(f, r) => sceneRef.current?.setVirtualMove(f, r)}
          />

          <LiftPanel
            state={liftState}
            onSelectFloor={(liftId, floor) => sceneRef.current?.requestLiftFloor(liftId, floor)}
            onToggleDoor={(liftId) => sceneRef.current?.toggleLiftDoor(liftId)}
          />

          <InteractionPromptBadge
            prompt={interactionPrompt}
            seated={pose.seated}
            onInteract={handleInteract}
          />

          <InteractionModal
            active={activeModal}
            onClose={() => setActiveModal(null)}
          />

          <div className="roam-crosshair" aria-hidden="true" />
        </>
      )}

      <AnimatePresence>
        {loading && (
          <LoadingOverlay progress={progress} status={status} error={loadError} />
        )}
      </AnimatePresence>
    </div>
  );
}
