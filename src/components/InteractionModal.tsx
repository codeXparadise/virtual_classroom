import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BookOpen, Monitor, Armchair, X, ChevronLeft, ChevronRight } from 'lucide-react';

export type InteractionKind = 'book' | 'chair' | 'computer' | 'info';

export interface InteractionPrompt {
  id: string;
  kind: InteractionKind;
  label: string;
  title: string;
  pos: { x: number; y: number; z: number };
}

interface BookPage {
  heading: string;
  body: string;
}

const BOOK_PAGES: BookPage[] = [
  {
    heading: 'Chapter I — Campus Architecture',
    body: 'The University Main Building unites neoclassical brick facades with a vaulted concrete rotunda dome. Daylight enters through tall clerestory windows, illuminating the marble galleries across three interconnected floors.',
  },
  {
    heading: 'Chapter II — Grand Library Archive',
    body: 'Room 101 houses curated references in Architecture, Computer Science, Applied Mathematics, and Design History. Twenty walnut bookcases flank quiet study tables overlooking the central atrium.',
  },
  {
    heading: 'Chapter III — Student Life',
    body: 'Beyond lecture halls and computer labs, visitors gather in G02 Canteen & Cafe, the shaded Rear Courtyard umbrellas, and the east-side all-weather Sports Turf.',
  },
];

interface InteractionPromptBadgeProps {
  prompt: InteractionPrompt | null;
  seated: boolean;
  onInteract: () => void;
}

export const InteractionPromptBadge: React.FC<InteractionPromptBadgeProps> = ({
  prompt,
  seated,
  onInteract,
}) => {
  if (!prompt && !seated) return null;

  const Icon =
    seated || prompt?.kind === 'chair'
      ? Armchair
      : prompt?.kind === 'book'
      ? BookOpen
      : Monitor;

  const text = seated ? 'Stand Up' : prompt?.label || 'Interact';

  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 10, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.95 }}
      onClick={onInteract}
      className="interact-prompt"
    >
      <span className="interact-key">E</span>
      <Icon size={14} />
      <span>{text}</span>
    </motion.button>
  );
};

interface InteractionModalProps {
  active: InteractionPrompt | null;
  onClose: () => void;
}

export const InteractionModal: React.FC<InteractionModalProps> = ({ active, onClose }) => {
  const [pageIdx, setPageIdx] = useState(0);

  return (
    <AnimatePresence>
      {active && active.kind !== 'chair' && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="modal-backdrop"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className="interaction-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="modal-title-group">
                {active.kind === 'book' ? <BookOpen size={17} /> : <Monitor size={17} />}
                <span>{active.title}</span>
              </div>
              <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            {active.kind === 'book' ? (
              <div className="book-reader">
                <h3 className="book-heading">{BOOK_PAGES[pageIdx].heading}</h3>
                <p className="book-body">{BOOK_PAGES[pageIdx].body}</p>
                <div className="book-nav">
                  <button
                    type="button"
                    disabled={pageIdx === 0}
                    onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                    className="book-nav-btn"
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  <span className="book-page-num">
                    Page {pageIdx + 1} / {BOOK_PAGES.length}
                  </span>
                  <button
                    type="button"
                    disabled={pageIdx === BOOK_PAGES.length - 1}
                    onClick={() => setPageIdx((p) => Math.min(BOOK_PAGES.length - 1, p + 1))}
                    className="book-nav-btn"
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <div className="terminal-view">
                <div className="terminal-line">{'>'} CAMPUS WORKSTATION ONLINE</div>
                <div className="terminal-line">{'>'} Location: {active.title}</div>
                <div className="terminal-line">{'>'} Hours: Mon – Sat, 08:30 AM – 06:30 PM</div>
                <div className="terminal-line">{'>'} Network: Campus-Fiber-10G [SECURE]</div>
                <p className="terminal-note">
                  Use the Bitmap Nav-Map in the corner to explore other rooms or press Esc to return.
                </p>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
