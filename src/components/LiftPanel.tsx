import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowUp, ArrowDown, DoorOpen, DoorClosed } from 'lucide-react';

export interface LiftHUDState {
  nearLift: boolean;
  liftId: 'west' | 'east';
  liftLabel: string;
  insideCab: boolean;
  cabFloor: 0 | 1 | 2;
  targetFloor: 0 | 1 | 2;
  playerFloor: 0 | 1 | 2;
  phase: 'idle' | 'doors_opening' | 'doors_open' | 'doors_closing' | 'moving';
}

interface LiftPanelProps {
  state: LiftHUDState | null;
  onSelectFloor: (liftId: 'west' | 'east', floor: 0 | 1 | 2) => void;
  onToggleDoor: (liftId: 'west' | 'east') => void;
}

const FLOOR_LABELS: Record<0 | 1 | 2, string> = { 0: 'G', 1: '1', 2: '2' };
const FLOOR_NAMES: Record<0 | 1 | 2, string> = {
  0: 'Ground',
  1: '1st Floor',
  2: '2nd Floor',
};

export const LiftPanel: React.FC<LiftPanelProps> = ({
  state,
  onSelectFloor,
  onToggleDoor,
}) => {
  return (
    <AnimatePresence>
      {state && state.nearLift && (
        <motion.div
          key="lift-panel"
          initial={{ opacity: 0, x: 24, scale: 0.95 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 20, scale: 0.95 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="lift-panel"
          aria-label={`${state.liftLabel} Control Panel`}
        >
          <div className="lift-panel-header">
            <span className="lift-panel-title">{state.liftLabel}</span>
            <span className="lift-floor-readout">
              {state.phase === 'moving' &&
                (state.targetFloor > state.cabFloor ? (
                  <ArrowUp size={13} />
                ) : (
                  <ArrowDown size={13} />
                ))}
              <strong>{FLOOR_LABELS[state.cabFloor]}</strong>
            </span>
          </div>

          <div className="lift-status-line">
            {state.phase === 'moving'
              ? `Moving to ${FLOOR_NAMES[state.targetFloor]}…`
              : state.phase === 'doors_open' || state.phase === 'doors_opening'
              ? state.insideCab
                ? 'Select destination floor'
                : 'Doors open — step inside'
              : state.cabFloor !== state.playerFloor
              ? `Cab at ${FLOOR_LABELS[state.cabFloor]} — press Call`
              : state.insideCab
              ? 'Ready — pick a floor'
              : 'Press Call / Open Door'}
          </div>

          <div className="lift-buttons-row">
            {([2, 1, 0] as const).map((fl) => {
              const isTarget = state.phase === 'moving' && state.targetFloor === fl;
              const isHere = state.cabFloor === fl && state.phase !== 'moving';
              return (
                <button
                  key={fl}
                  type="button"
                  onClick={() => onSelectFloor(state.liftId, fl)}
                  className={`lift-btn ${isTarget ? 'target' : ''} ${isHere ? 'here' : ''}`}
                  title={`Go to ${FLOOR_NAMES[fl]}`}
                >
                  {FLOOR_LABELS[fl]}
                </button>
              );
            })}
          </div>

          <div className="lift-actions-row">
            <button
              type="button"
              className="lift-action-btn"
              onClick={() => onSelectFloor(state.liftId, state.playerFloor)}
              disabled={state.phase === 'moving' && state.targetFloor === state.playerFloor}
            >
              Call ({FLOOR_LABELS[state.playerFloor]})
            </button>

            <button
              type="button"
              className="lift-action-btn"
              onClick={() => onToggleDoor(state.liftId)}
              disabled={state.phase === 'moving' || state.cabFloor !== state.playerFloor}
            >
              {state.phase === 'doors_open' || state.phase === 'doors_opening' ? (
                <>
                  <DoorClosed size={13} />
                  <span>Close</span>
                </>
              ) : (
                <>
                  <DoorOpen size={13} />
                  <span>Open</span>
                </>
              )}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
