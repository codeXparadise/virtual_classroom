import React from 'react';
import { motion } from 'framer-motion';

interface LoadingOverlayProps {
  progress: number;
  status: string;
  error: string | null;
}

export const LoadingOverlay: React.FC<LoadingOverlayProps> = ({ progress, status, error }) => {
  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.55, ease: 'easeInOut' }}
      className="loading-overlay"
    >
      <div className="loading-card">
        <div className="loading-badge">3D CAMPUS WALKTHROUGH</div>
        <h1 className="loading-title">University Campus</h1>
        <p className="loading-status">{error ? error : status}</p>
        {!error && (
          <div className="loading-bar-track">
            <motion.div
              className="loading-bar-fill"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, progress)}%` }}
              transition={{ duration: 0.35 }}
            />
          </div>
        )}
        <div className="loading-hint">
          <span>WASD / Arrows</span> Move &nbsp;•&nbsp; <span>Drag / Click</span> Look &nbsp;•&nbsp; <span>Map Pins</span> Navigate
        </div>
      </div>
    </motion.div>
  );
};
