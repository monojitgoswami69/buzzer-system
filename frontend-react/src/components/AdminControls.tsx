import type { BuzzerStatus } from '@/types';
import { cn } from '@/lib/utils';

type AdminAction = 'enable_buzzer' | 'disable_buzzer' | 'reset_buzzer';

interface AdminControlsProps {
  buzzerStatus: BuzzerStatus;
  onAction: (action: AdminAction) => void;
}

export function AdminControls({ buzzerStatus, onAction }: AdminControlsProps) {
  const isEnabled = buzzerStatus === 'enabled';
  const isDisabled = buzzerStatus === 'disabled';

  const getStatusText = () => {
    if (isEnabled) {
      return <span className="text-tertiary">Buzzer Enabled</span>;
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
            disabled={isEnabled}
            className={cn(
              'w-full h-28 md:h-32 flex flex-col items-center justify-center rounded-xl shadow-sm transition-all',
              isEnabled
                ? 'bg-tertiary text-on-tertiary opacity-50 cursor-not-allowed'
                : 'bg-tertiary text-on-tertiary hover:opacity-95 active:scale-[0.98]'
            )}
          >
            <span className="text-2xl md:text-3xl font-black tracking-[0.1em]">ENABLE</span>
            <span className="text-[10px] md:text-xs font-bold mt-1 uppercase tracking-widest opacity-80">
              Activate Listening Mode
            </span>
          </button>

          {/* Disable Button */}
          <button
            type="button"
            onClick={() => onAction('disable_buzzer')}
            disabled={isDisabled}
            className={cn(
              'w-full h-28 md:h-32 flex flex-col items-center justify-center rounded-xl shadow-sm transition-all',
              isDisabled
                ? 'bg-error text-on-error opacity-50 cursor-not-allowed'
                : 'bg-error text-on-error hover:opacity-95 active:scale-[0.98]'
            )}
          >
            <span className="text-2xl md:text-3xl font-black tracking-[0.1em]">DISABLE</span>
            <span className="text-[10px] md:text-xs font-bold mt-1 uppercase tracking-widest opacity-80">
              Lock All Inputs
            </span>
          </button>

          {/* Reset Button */}
          <button
            type="button"
            onClick={() => onAction('reset_buzzer')}
            disabled={isEnabled}
            className={cn(
              'w-full h-28 md:h-32 flex flex-col items-center justify-center rounded-xl transition-all border',
              isEnabled
                ? 'bg-surface-container-high border-outline-variant text-on-surface opacity-50 cursor-not-allowed'
                : 'bg-surface-container-high border-outline-variant text-on-surface hover:bg-surface-container-highest active:scale-[0.98]'
            )}
          >
            <span className="text-2xl md:text-3xl font-black tracking-[0.1em]">RESET</span>
            <span className="text-[10px] md:text-xs font-bold text-on-surface-variant mt-1 uppercase tracking-widest">
              Clear Timeline (Next Round)
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
