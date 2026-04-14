import { useEffect, useCallback } from 'react';
import type { BuzzerStatus } from '@/types';
import { cn } from '@/lib/utils';

interface BuzzerButtonProps {
  status: BuzzerStatus;
  hasBuzzed: boolean;
  onBuzz: () => void;
}

export function BuzzerButton({ status, hasBuzzed, onBuzz }: BuzzerButtonProps) {
  const isEnabled = status === 'enabled' && !hasBuzzed;

  // Handle keyboard buzz (spacebar)
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.code === 'Space' && isEnabled) {
        event.preventDefault();
        onBuzz();
      }
    },
    [isEnabled, onBuzz]
  );

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Determine button state
  const getStatusText = () => {
    if (hasBuzzed) {
      return <span className="text-primary">Buzzed!</span>;
    }
    if (status === 'enabled') {
      return <span className="text-tertiary">Buzzer Active</span>;
    }
    if (status === 'unavailable') {
      return <span className="text-on-surface-variant">Unavailable This Cycle</span>;
    }
    return <span className="text-on-surface-variant">Waiting...</span>;
  };

  const getButtonClasses = () => {
    if (hasBuzzed) {
      return 'bg-surface-container text-on-surface-variant cursor-not-allowed opacity-50';
    }
    if (status === 'enabled') {
      return 'bg-tertiary text-on-tertiary cursor-pointer hover:opacity-95 buzzer-enabled';
    }
    return 'bg-surface-container text-on-surface-variant cursor-not-allowed';
  };

  return (
    <div className="max-w-md w-full">
      {/* Buzzer Status */}
      <div className="mb-6 md:mb-8">
        <div className="text-lg md:text-xl font-bold uppercase tracking-[0.2em] text-on-surface-variant">
          {getStatusText()}
        </div>
      </div>

      {/* Buzzer Button */}
      <div className="flex justify-center mb-6 md:mb-8">
        <button
          type="button"
          disabled={!isEnabled}
          onClick={onBuzz}
          className={cn('buzzer-button', getButtonClasses())}
        >
          BUZZ
        </button>
      </div>

      {/* Hint */}
      <div className="text-[10px] md:text-xs text-on-surface-variant uppercase tracking-widest">
        Press spacebar or click to buzz
      </div>
    </div>
  );
}
