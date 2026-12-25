import React from 'react';
import { Clock, Sunrise, Sun, Sunset, Moon, type LucideIcon } from 'lucide-react';

export type TimePreset = 'auto' | 'morning' | 'noon' | 'evening' | 'night';

interface TimeOfDayBarProps {
  value: TimePreset;
  resolved: Exclude<TimePreset, 'auto'>;
  onChange: (preset: TimePreset) => void;
}

const ITEMS: { id: TimePreset; label: string; Icon: LucideIcon }[] = [
  { id: 'auto', label: 'Auto', Icon: Clock },
  { id: 'morning', label: 'Morning', Icon: Sunrise },
  { id: 'noon', label: 'Day', Icon: Sun },
  { id: 'evening', label: 'Evening', Icon: Sunset },
  { id: 'night', label: 'Night', Icon: Moon },
];

export const TimeOfDayBar: React.FC<TimeOfDayBarProps> = ({ value, resolved, onChange }) => {
  return (
    <div className="tod-bar" role="group" aria-label="Environment time of day lighting">
      {ITEMS.map(({ id, label, Icon }) => {
        const active = value === id;
        const isCurrentAuto = value === 'auto' && id === resolved;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={`tod-btn ${active ? 'active' : ''} ${isCurrentAuto ? 'auto-match' : ''}`}
            title={
              id === 'auto'
                ? `Auto-match device clock (currently ${resolved})`
                : `Switch lighting to ${label}`
            }
          >
            <Icon size={13} />
            <span className="tod-label">{label}</span>
          </button>
        );
      })}
    </div>
  );
};
