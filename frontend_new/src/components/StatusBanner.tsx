import type { ConnectionStatus } from '@/types';
import { cn } from '@/lib/utils';

interface StatusBannerProps {
  status: ConnectionStatus;
}

const statusConfig = {
  connecting: {
    bg: 'bg-yellow-50',
    text: 'text-yellow-700',
    dot: 'bg-yellow-600',
    label: 'Connecting...',
  },
  connected: {
    bg: 'bg-green-50',
    text: 'text-green-700',
    dot: 'bg-green-600',
    label: 'Connected',
  },
  disconnected: {
    bg: 'bg-red-50',
    text: 'text-red-700',
    dot: 'bg-red-600',
    label: 'Disconnected',
  },
} as const;

export function StatusBanner({ status }: StatusBannerProps) {
  const config = statusConfig[status];

  return (
    <div className={cn('w-full py-3 flex items-center justify-center gap-3', config.bg)}>
      <span className="relative flex h-3 w-3">
        <span
          className={cn(
            'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
            config.dot
          )}
        />
        <span className={cn('relative inline-flex rounded-full h-3 w-3', config.dot)} />
      </span>
      <span className={cn('text-xl font-black uppercase tracking-[0.2em]', config.text)}>
        {config.label}
      </span>
    </div>
  );
}
