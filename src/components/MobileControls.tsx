import React, { useRef, useState } from 'react';
import { Compass } from 'lucide-react';

interface MobileControlsProps {
  gyroEnabled: boolean;
  onToggleGyro: () => void;
  onMoveVector: (forward: number, right: number) => void;
}

const JOY_RADIUS = 38;

export const MobileControls: React.FC<MobileControlsProps> = ({
  gyroEnabled,
  onToggleGyro,
  onMoveVector,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const touchIdRef = useRef<number | null>(null);

  const updateStick = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > JOY_RADIUS) {
      dx = (dx / dist) * JOY_RADIUS;
      dy = (dy / dist) * JOY_RADIUS;
    }
    setKnob({ x: dx, y: dy });
    onMoveVector(-dy / JOY_RADIUS, dx / JOY_RADIUS);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    if (!t) return;
    touchIdRef.current = t.identifier;
    updateStick(t.clientX, t.clientY);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchIdRef.current === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === touchIdRef.current) {
        updateStick(t.clientX, t.clientY);
        break;
      }
    }
  };

  const handleTouchEnd = () => {
    touchIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onMoveVector(0, 0);
  };

  return (
    <>
      <button
        type="button"
        onClick={onToggleGyro}
        className={`gyro-toggle-btn ${gyroEnabled ? 'active' : ''}`}
        title={gyroEnabled ? 'Disable Phone Gyroscope Look' : 'Enable Phone Gyroscope Look'}
      >
        <Compass size={14} />
        <span>{gyroEnabled ? 'Gyro ON' : 'Gyro'}</span>
      </button>

      <div
        ref={padRef}
        className="mobile-joystick"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        aria-label="Movement joystick"
      >
        <div
          className="mobile-joystick-knob"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>
    </>
  );
};
