import type { BuzzerStatus } from '@/types';
import { cn } from '@/lib/utils';

type AdminAction = 'enable_buzzer' | 'disable_buzzer' | 'reset_buzzer' | 'lock_buzzer' | 'full_reset';

interface AdminControlsProps {
  buzzerStatus: BuzzerStatus;
  onAction: (action: AdminAction) => void;
}

export function AdminControls({ buzzerStatus, onAction }: AdminControlsProps) {
  const isEnabled = buzzerStatus === 'enabled';
  const isLocked = buzzerStatus === 'locked';
  const isDisabled = buzzerStatus === 'disabled';

  const getStatusText = () => {
    if (isEnabled) {
      return <span className="text-tertiary">Buzzer Enabled</span>;
    }
    if (isLocked) {
      return <span className="text-error">Buzzer Locked</span>;
    }
    return <span className="text-on-surface-variant">Buzzer Disabled</span>;
  };

  return (
    <section className="min-h-[60vh] md:min-h-0 flex-1 flex flex-col items-center justify-center bg-white p-6 md:p-8 lg:p-12 text-center md:border-r border-surface-container">
      <div className="max-w-md w-full">
        {/* Status Display */}
        <div className="mb-8 md:mb-12">
          <div className="text-lg md:text-xl font-bold uppercase tracking-[0.2em] text-on-surface-variant">
            {getStatusText()}
          </div>
        </div>

        {/* Control Buttons */}
        <div className="space-y-3 md:space-y-4">
          {/* Enable Button */}
          <button
            type="button"
            onClick={() => onAction('enable_buzzer')}
            disabled={isEnabled || isLocked}
            className={cn(
              'w-full h-24 md:h-28 flex flex-col items-center justify-center rounded-xl shadow-sm transition-all',
              isEnabled || isLocked
                ? 'bg-tertiary text-on-tertiary opacity-50 cursor-not-allowed'
                : 'bg-tertiary text-on-tertiary hover:opacity-95 active:scale-[0.98]'
            )}
          >
            <span className="text-xl md:text-2xl font-black tracking-[0.1em]">ENABLE</span>
            <span className="text-[9px] md:text-[10px] font-bold mt-1 uppercase tracking-widest opacity-80">
              Activate Listening Mode
            </span>
          </button>

          {/* Disable Button */}
          <button
            type="button"
            onClick={() => onAction('disable_buzzer')}
            disabled={isDisabled}
            className={cn(
              'w-full h-24 md:h-28 flex flex-col items-center justify-center rounded-xl shadow-sm transition-all',
              isDisabled
                ? 'bg-error text-on-error opacity-50 cursor-not-allowed'
                : 'bg-error text-on-error hover:opacity-95 active:scale-[0.98]'
            )}
          >
            <span className="text-xl md:text-2xl font-black tracking-[0.1em]">DISABLE</span>
            <span className="text-[9px] md:text-[10px] font-bold mt-1 uppercase tracking-widest opacity-80">
              Lock All Inputs
            </span>
          </button>

          {/* Lock Button */}
          <button
            type="button"
            onClick={() => onAction('lock_buzzer')}
            disabled={!isEnabled}
            className={cn(
              'w-full h-24 md:h-28 flex flex-col items-center justify-center rounded-xl transition-all border',
              !isEnabled
                ? 'bg-surface-container-high border-outline-variant text-on-surface opacity-50 cursor-not-allowed'
                : 'bg-yellow-500 border-yellow-600 text-white hover:opacity-95 active:scale-[0.98]'
            )}
          >
            <span className="text-xl md:text-2xl font-black tracking-[0.1em]">LOCK</span>
            <span className="text-[9px] md:text-[10px] font-bold mt-1 uppercase tracking-widest opacity-80">
              Freeze Rankings
            </span>
          </button>

          {/* Reset Button */}
          <button
            type="button"
            onClick={() => onAction('reset_buzzer')}
            disabled={isEnabled}
            className={cn(
              'w-full h-24 md:h-28 flex flex-col items-center justify-center rounded-xl transition-all border',
              isEnabled
                ? 'bg-surface-container-high border-outline-variant text-on-surface opacity-50 cursor-not-allowed'
                : 'bg-surface-container-high border-outline-variant text-on-surface hover:bg-surface-container-highest active:scale-[0.98]'
            )}
          >
            <span className="text-xl md:text-2xl font-black tracking-[0.1em]">RESET</span>
            <span className="text-[9px] md:text-[10px] font-bold text-on-surface-variant mt-1 uppercase tracking-widest">
              Clear Timeline (Next Round)
            </span>
          </button>

          {/* Full Reset Button */}
          <button
            type="button"
            onClick={() => {
              if (confirm('Are you sure you want to perform a full reset? This will clear all data and reset the round counter.')) {
                onAction('full_reset');
              }
            }}
            disabled={isEnabled}
            className={cn(
              'w-full h-16 md:h-20 flex flex-col items-center justify-center rounded-xl transition-all border',
              isEnabled
                ? 'bg-surface-container border-outline-variant text-on-surface-variant opacity-50 cursor-not-allowed'
                : 'bg-surface-container border-error/30 text-error hover:bg-error/10 active:scale-[0.98]'
            )}
          >
            <span className="text-base md:text-lg font-black tracking-[0.1em]">FULL RESET</span>
            <span className="text-[8px] md:text-[9px] font-bold mt-0.5 uppercase tracking-widest opacity-70">
              Clear Everything
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
