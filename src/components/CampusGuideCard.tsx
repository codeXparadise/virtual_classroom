import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Volume2,
  VolumeX,
  Compass,
  ArrowRight,
  RotateCcw,
  Navigation,
  ChevronDown,
  ChevronUp,
  MessageSquare,
} from 'lucide-react';
import type { CampusLocation, GuideQuestion } from '../data/campusLocations';

interface CampusGuideCardProps {
  location: CampusLocation;
  teacherState: 'idle' | 'guiding' | 'waiting';
  tourActive: boolean;
  tourIndex: number;
  tourLength: number;
  audioEnabled: boolean;
  autoFollow: boolean;
  dismissed: boolean;
  collapsed: boolean;
  onToggleAudio: () => void;
  onToggleAutoFollow: () => void;
  onDismiss: () => void;
  onRestore: () => void;
  onToggleCollapsed: () => void;
  onQuestionClick: (q: GuideQuestion) => void;
  onNextTourStop: () => void;
  onBackToGate: () => void;
}

export const CampusGuideCard: React.FC<CampusGuideCardProps> = ({
  location,
  teacherState,
  tourActive,
  tourIndex,
  tourLength,
  audioEnabled,
  autoFollow,
  dismissed,
  collapsed,
  onToggleAudio,
  onToggleAutoFollow,
  onDismiss,
  onRestore,
  onToggleCollapsed,
  onQuestionClick,
  onNextTourStop,
  onBackToGate,
}) => {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (collapsed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    setTilt({ x: nx * 2.2, y: -ny * 2.2 });
  };

  const statusLabel =
    teacherState === 'guiding'
      ? autoFollow
        ? `Auto → ${location.shortName}`
        : `Leading to ${location.shortName}`
      : teacherState === 'waiting'
      ? 'Waiting for you…'
      : location.shortName;

  const messageText =
    teacherState === 'guiding'
      ? autoFollow
        ? `Auto-following guide to ${location.name}. Click this message to hide while moving.`
        : `Follow me! Walk with Arrow keys / WASD along the golden trail to ${location.name}. Click to hide.`
      : teacherState === 'waiting'
      ? `I'm waiting right ahead! Turn on Auto or catch up with W/Arrows to visit ${location.name}.`
      : location.description;

  // Compact restore pill when the user clicked the message box to dismiss it
  if (dismissed) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        className="guide-minimized-bar"
      >
        <button
          type="button"
          className="guide-reopen-btn"
          onClick={onRestore}
          title="Open Campus Guide panel"
        >
          <MessageSquare size={14} />
          <span>{teacherState === 'idle' ? location.shortName : statusLabel}</span>
        </button>

        <button
          type="button"
          className={`guide-auto-chip ${autoFollow ? 'active' : ''}`}
          onClick={onToggleAutoFollow}
          title={autoFollow ? 'Stop Auto-Follow Guide' : 'Auto-Follow Guide automatically'}
          aria-pressed={autoFollow}
        >
          <Navigation size={13} />
          <span>{autoFollow ? 'Auto ON' : 'Auto'}</span>
        </button>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={`guide-wrapper ${collapsed ? 'is-collapsed' : ''}`}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setTilt({ x: 0, y: 0 })}
      style={{
        transform: collapsed
          ? 'none'
          : `perspective(900px) rotateY(${tilt.x}deg) rotateX(${tilt.y}deg)`,
      }}
    >
      <div className="guide-header-row">
        <div className="guide-badge">
          <button
            type="button"
            className="guide-audio-btn"
            onClick={onToggleAudio}
            aria-label={audioEnabled ? 'Mute Campus Guide Audio' : 'Enable Campus Guide Audio'}
            title={audioEnabled ? 'Mute narration & footsteps (M)' : 'Enable voice narration & footsteps (M)'}
          >
            {audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <span>CAMPUS GUIDE</span>
        </div>

        <div className="guide-header-actions">
          <button
            type="button"
            className={`guide-auto-chip ${autoFollow ? 'active' : ''}`}
            onClick={onToggleAutoFollow}
            title={
              autoFollow
                ? 'Auto-Follow is ON — click to switch to manual walking'
                : 'Turn ON Auto-Follow to walk behind the guide automatically'
            }
            aria-pressed={autoFollow}
          >
            <Navigation size={12} />
            <span>{autoFollow ? 'Auto ON' : 'Auto'}</span>
          </button>

          <button
            type="button"
            className="guide-collapse-btn"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Expand guide panel' : 'Collapse guide panel'}
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
          >
            {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            key="guide-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="guide-card-clip"
          >
            <div className="guide-card">
              <div className="guide-card-status-row">
                <span className="guide-location-inline">
                  <Compass size={12} />
                  <span>{statusLabel}</span>
                </span>
                <span className="guide-dismiss-hint">Click message to hide</span>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={`${location.id}-${teacherState}-${autoFollow}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                >
                  <button
                    type="button"
                    className="guide-text-clickable"
                    onClick={onDismiss}
                    title="Click to hide message box (it reappears when you reach your destination)"
                  >
                    <p className="guide-text">{messageText}</p>
                  </button>

                  <div className="guide-options">
                    {location.questions.map((q, idx) => (
                      <motion.button
                        key={q.id}
                        type="button"
                        whileHover={{ x: 4, scale: 1.01 }}
                        whileTap={{ scale: 0.99 }}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.04, duration: 0.18 }}
                        onClick={() => onQuestionClick(q)}
                        className="guide-pill"
                      >
                        <span className="guide-dot" />
                        <span className="guide-pill-label">{q.label}</span>
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              </AnimatePresence>

              <div className="guide-footer">
                <span className="guide-controls-hint">
                  ↑↓/WASD Walk &nbsp;•&nbsp; ←→ Turn &nbsp;•&nbsp; Shift Run
                </span>

                {tourActive && teacherState === 'idle' && (
                  <button type="button" onClick={onNextTourStop} className="guide-micro-btn primary">
                    <span>
                      Next ({tourIndex + 1}/{tourLength})
                    </span>
                    <ArrowRight size={13} />
                  </button>
                )}

                {location.id !== 'main_gate' && (
                  <button type="button" onClick={onBackToGate} className="guide-micro-btn">
                    <RotateCcw size={12} />
                    <span>Gate</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
