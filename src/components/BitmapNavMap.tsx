import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CAMPUS_LOCATIONS,
  CampusLocation,
  FloorId,
  MAP_PINS_BY_FLOOR,
  Vec3Tuple,
} from '../data/campusLocations';
import type { PlayerPose } from '../engine/FirstPersonController';

interface BitmapNavMapProps {
  pose: PlayerPose;
  selectedFloor: FloorId;
  onFloorChange: (floor: FloorId) => void;
  activeTarget: CampusLocation | null;
  activePath: Vec3Tuple[];
  onSelectLocation: (locationId: string) => void;
}

// Accurate bounds matching campus_master_fixed.blend (Blender X->Three X, Blender Y->Three -Z)
const WORLD_MIN_X = -68;
const WORLD_MAX_X = 92;
const WORLD_MIN_Z = -58;
const WORLD_MAX_Z = 76;

const RADAR_SIZE = 204;

function worldToMap(wx: number, wz: number, size: number): { x: number; y: number } {
  const nx = (wx - WORLD_MIN_X) / (WORLD_MAX_X - WORLD_MIN_X);
  const nz = (wz - WORLD_MIN_Z) / (WORLD_MAX_Z - WORLD_MIN_Z);
  return {
    x: nx * size,
    y: nz * size,
  };
}

function drawBitmapRect(
  ctx: CanvasRenderingContext2D,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  fill: string,
  size: number,
  stroke?: string
) {
  const p1 = worldToMap(x1, z1, size);
  const p2 = worldToMap(x2, z2, size);
  ctx.fillStyle = fill;
  ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
  }
}

export const BitmapNavMap: React.FC<BitmapNavMapProps> = ({
  pose,
  selectedFloor,
  onFloorChange,
  activeTarget,
  activePath,
  onSelectLocation,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredPin, setHoveredPin] = useState<CampusLocation | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = RADAR_SIZE * dpr;
    canvas.height = RADAR_SIZE * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    ctx.save();
    ctx.beginPath();
    ctx.arc(RADAR_SIZE / 2, RADAR_SIZE / 2, RADAR_SIZE / 2 - 2, 0, Math.PI * 2);
    ctx.clip();

    // Base exterior campus lawn
    ctx.fillStyle = selectedFloor === 'G' ? '#497352' : '#2d4154';
    ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    // Subtle bitmap tile grid overlay
    ctx.fillStyle = selectedFloor === 'G' ? 'rgba(130,190,120,0.12)' : 'rgba(148,184,218,0.08)';
    const tile = 9;
    for (let gx = 0; gx < RADAR_SIZE; gx += tile) {
      for (let gy = 0; gy < RADAR_SIZE; gy += tile) {
        if ((gx / tile + gy / tile) % 2 === 0) {
          ctx.fillRect(gx, gy, tile - 1, tile - 1);
        }
      }
    }

    if (selectedFloor === 'G') {
      // External avenue road (Blender Y=-74..-61.5 -> Three Z=+61.5..+74)
      drawBitmapRect(ctx, -68, 61.5, 92, 74, '#334155', RADAR_SIZE);
      // Campus Entry Driveway -> East Access Road -> Parking Approach
      drawBitmapRect(ctx, -4.8, 42.2, 4.8, 61.5, '#475569', RADAR_SIZE);
      drawBitmapRect(ctx, 4.8, 43.5, 43.2, 49.5, '#475569', RADAR_SIZE);
      drawBitmapRect(ctx, 37.2, 31.0, 43.5, 49.5, '#475569', RADAR_SIZE);

      // Parking Lot (X=43..81, Blender Y=-43..-25 -> Three Z=25..43)
      drawBitmapRect(ctx, 43, 25, 81, 43, '#475569', RADAR_SIZE, '#e2e8f0');

      // Connected Brick Plazas & Side Walkways
      drawBitmapRect(ctx, -22, 26, 22, 42, '#a06b54', RADAR_SIZE); // Plaza Front
      drawBitmapRect(ctx, -27, -44.5, 27, -22.5, '#7a5244', RADAR_SIZE); // Plaza Rear
      drawBitmapRect(ctx, -44, -29, -38, 30.5, '#9d6d59', RADAR_SIZE); // Walkway West
      drawBitmapRect(ctx, 37.5, -29, 43, 30.5, '#9d6d59', RADAR_SIZE); // Walkway East
      drawBitmapRect(ctx, -38, 26, -21.8, 30.5, '#9d6d59', RADAR_SIZE); // SW connector
      drawBitmapRect(ctx, 21.8, 26, 37.6, 30.5, '#9d6d59', RADAR_SIZE); // SE connector
      drawBitmapRect(ctx, -38, -29, -26.8, -24, '#9d6d59', RADAR_SIZE); // NW connector
      drawBitmapRect(ctx, 26.8, -29, 37.6, -24, '#9d6d59', RADAR_SIZE); // NE connector
      drawBitmapRect(ctx, 42.9, 16.2, 48, 25, '#9d6d59', RADAR_SIZE); // East -> Turf gate

      // Main gate pillars
      drawBitmapRect(ctx, -12, 55, -5.5, 57, '#c27b61', RADAR_SIZE, '#f8fafc');
      drawBitmapRect(ctx, 5.5, 55, 12, 57, '#c27b61', RADAR_SIZE, '#f8fafc');

      // Rear courtyard planter
      const island = worldToMap(0, -36.5, RADAR_SIZE);
      ctx.fillStyle = '#4e9158';
      ctx.beginPath();
      ctx.arc(island.x, island.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d6d3d1';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Sports Turf (X=48..84, Blender Y=-22..34 -> Three Z=-34..22)
      drawBitmapRect(ctx, 48, -34, 84, 22, '#2d8a4e', RADAR_SIZE, '#bbf7d0');

      // Building Main Footprint (Ground Floor)
      drawBitmapRect(ctx, -36, -17, 36, 17, '#d9d5cc', RADAR_SIZE, '#475569');
      // Wing rooms
      drawBitmapRect(ctx, 16, 0.5, 35.5, 16.5, '#8b6bb8', RADAR_SIZE, '#1e293b'); // G01 Auditorium
      drawBitmapRect(ctx, -35.5, -1.5, -16, 16.5, '#d97736', RADAR_SIZE, '#1e293b'); // G02 Canteen
      drawBitmapRect(ctx, 16, -16.5, 26, -4, '#34a87f', RADAR_SIZE, '#1e293b'); // G03 Admin
      drawBitmapRect(ctx, 26, -16.5, 35.5, -4, '#10946d', RADAR_SIZE, '#1e293b'); // G03B Staff Meeting
      drawBitmapRect(ctx, -35.5, -16.5, -26.5, -6.5, '#64748b', RADAR_SIZE, '#1e293b'); // G04 Washrooms
    } else if (selectedFloor === '1') {
      // Full-footprint First Floor Slab
      drawBitmapRect(ctx, -36, -17, 36, 17, '#cbd5e1', RADAR_SIZE, '#334155');
      // 101 Grand Library (West wing, around NW WC)
      drawBitmapRect(ctx, -35.5, -16.5, -14, 16.5, '#ca9f2b', RADAR_SIZE, '#1e293b');
      // 104 Relocated Washrooms (NW corner — matches GF/F2 plumbing stack!)
      drawBitmapRect(ctx, -35.5, -16.5, -26.5, -6.5, '#64748b', RADAR_SIZE, '#1e293b');
      // 102 Lecture Hall (East South)
      drawBitmapRect(ctx, 16, 1.5, 35.5, 16.5, '#4b86d4', RADAR_SIZE, '#1e293b');
      // 103 Seminar Hall (East North)
      drawBitmapRect(ctx, 16, -16.5, 35.5, -3, '#9362cc', RADAR_SIZE, '#1e293b');
    } else {
      // Full-footprint Second Floor Slab
      drawBitmapRect(ctx, -36, -17, 36, 17, '#cbd5e1', RADAR_SIZE, '#334155');
      // 201 Computer Labs (East South)
      drawBitmapRect(ctx, 18, -2.5, 35.5, 16.5, '#0891b2', RADAR_SIZE, '#1e293b');
      // 202 Multi-Purpose Hall (Shifted +4.3m East — clear of East Lift!)
      drawBitmapRect(ctx, 14.8, -16.5, 29.3, -6.2, '#db4f92', RADAR_SIZE, '#1e293b');
      // 203A/B Classrooms (West South)
      drawBitmapRect(ctx, -35.5, -0.5, -16, 16.5, '#6366f1', RADAR_SIZE, '#1e293b');
      // 204 Faculty Room (West North)
      drawBitmapRect(ctx, -35.5, -6.5, -16, -0.5, '#0d9488', RADAR_SIZE, '#1e293b');
      // 205 Washrooms (NW corner)
      drawBitmapRect(ctx, -35.5, -16.5, -26.5, -6.5, '#64748b', RADAR_SIZE, '#1e293b');
    }

    // Central Rotunda ring (visible on every floor)
    const rot = worldToMap(0, 0, RADAR_SIZE);
    ctx.beginPath();
    ctx.arc(rot.x, rot.y, 12, 0, Math.PI * 2);
    ctx.fillStyle = selectedFloor === 'G' ? '#f3efe6' : 'rgba(30,41,59,0.55)';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#94a3b8';
    ctx.stroke();

    // West & East Lift Shafts (exact coords: X=±[11.5,14.5], Three Z=[-13,-10])
    drawBitmapRect(ctx, -14.5, -13, -11.5, -10, '#38bdf8', RADAR_SIZE, '#0f172a');
    drawBitmapRect(ctx, 11.5, -13, 14.5, -10, '#38bdf8', RADAR_SIZE, '#0f172a');
    // Stairwells matching exact floor cutouts
    if (selectedFloor === '1') {
      drawBitmapRect(ctx, -13, -3.55, -10.25, 5.9, '#fbbf24', RADAR_SIZE, '#1e293b');
      drawBitmapRect(ctx, 10.25, -3.55, 13, 5.9, '#fbbf24', RADAR_SIZE, '#1e293b');
    } else if (selectedFloor === '2') {
      drawBitmapRect(ctx, -13, 6.25, -10.25, 14.15, '#fbbf24', RADAR_SIZE, '#1e293b');
      drawBitmapRect(ctx, 10.25, 6.25, 13, 14.15, '#fbbf24', RADAR_SIZE, '#1e293b');
    } else {
      drawBitmapRect(ctx, -13, -3.4, -10.25, 5.8, '#fbbf24', RADAR_SIZE, '#1e293b');
      drawBitmapRect(ctx, 10.25, -3.4, 13, 5.8, '#fbbf24', RADAR_SIZE, '#1e293b');
    }

    // Draw golden active route line
    if (activePath.length > 1) {
      ctx.save();
      ctx.beginPath();
      activePath.forEach((pt, idx) => {
        const p = worldToMap(pt.x, pt.z, RADAR_SIZE);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
    }

    // Draw clickable room pins for selected floor
    const pins = MAP_PINS_BY_FLOOR[selectedFloor] || [];
    for (const pin of pins) {
      const p = worldToMap(pin.pinX, pin.pinZ, RADAR_SIZE);
      const isTarget = activeTarget?.id === pin.id;
      const isHovered = hoveredPin?.id === pin.id;

      ctx.beginPath();
      ctx.arc(p.x, p.y, isTarget ? 5.8 : isHovered ? 4.9 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = isTarget ? '#facc15' : pin.mapColor;
      ctx.fill();
      ctx.lineWidth = isTarget ? 1.8 : 1.1;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      if (isTarget) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Player live directional arrow
    const pl = worldToMap(pose.x, pose.z, RADAR_SIZE);
    ctx.save();
    ctx.translate(pl.x, pl.y);
    ctx.rotate(-pose.yaw);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 22, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.8, 5.5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-5.8, 5.5);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }, [pose, selectedFloor, activeTarget, activePath, hoveredPin]);

  const findPinAtEvent = (e: React.MouseEvent<HTMLCanvasElement>): CampusLocation | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const pins = MAP_PINS_BY_FLOOR[selectedFloor] || [];
    let best: CampusLocation | null = null;
    let bestDist = 14;
    for (const pin of pins) {
      const p = worldToMap(pin.pinX, pin.pinZ, RADAR_SIZE);
      const d = Math.hypot(mx - p.x, my - p.y);
      if (d < bestDist) {
        bestDist = d;
        best = pin;
      }
    }
    return best;
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pin = findPinAtEvent(e);
    if (pin) {
      onSelectLocation(pin.id);
    }
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setHoveredPin(findPinAtEvent(e));
  };

  const floors: { id: FloorId; label: string }[] = [
    { id: 'G', label: 'G' },
    { id: '1', label: '1' },
    { id: '2', label: '2' },
  ];

  const coordsText = `${pose.x.toFixed(0)}E  ${(-pose.z).toFixed(0)}N  FL-${pose.floor}`;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9, y: -12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="navmap-wrapper"
    >
      <div className="navmap-meta">
        <div className="navmap-title">BITMAP NAV-MAP</div>
        <div className="navmap-sub">NAVIGATION MAP</div>
        <div className="navmap-coords">{coordsText}</div>
      </div>

      <div className="navmap-radar-column">
        <div className="navmap-ring">
          <span className="compass-label compass-n">N</span>
          <span className="compass-label compass-e">E</span>
          <span className="compass-label compass-s">S</span>
          <span className="compass-label compass-w">W</span>

          <canvas
            ref={canvasRef}
            width={RADAR_SIZE}
            height={RADAR_SIZE}
            onClick={handleCanvasClick}
            onMouseMove={handleCanvasMove}
            onMouseLeave={() => setHoveredPin(null)}
            className="navmap-canvas"
            style={{ width: RADAR_SIZE, height: RADAR_SIZE, cursor: hoveredPin ? 'pointer' : 'crosshair' }}
            aria-label="Campus Bitmap Navigation Radar"
          />

          {hoveredPin && (
            <div className="navmap-tooltip">
              <span className="navmap-tooltip-code">{hoveredPin.code}</span>
              {hoveredPin.shortName}
            </div>
          )}
        </div>

        <div className="navmap-floors" role="tablist" aria-label="Floor selector">
          {floors.map((f) => {
            const active = selectedFloor === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onFloorChange(f.id)}
                className={`floor-pill ${active ? 'active' : ''}`}
                title={`View Floor ${f.label}`}
              >
                {f.label}
              </button>
            );
          })}
          {activeTarget && (
            <span className="navmap-active-tag">
              {CAMPUS_LOCATIONS[activeTarget.id]?.shortName}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
};
