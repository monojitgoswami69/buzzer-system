import type { BuzzResult } from '@/types';
import { cn, formatReactionTime, padNumber } from '@/lib/utils';
import { useClock } from '@/hooks/useClock';

interface BuzzTimelineProps {
  results: BuzzResult[];
  isMobile?: boolean;
}

export function BuzzTimeline({ results, isMobile = false }: BuzzTimelineProps) {
  const currentTime = useClock();

  return (
    <section
      className={cn(
        'flex flex-col bg-surface-container-low',
        isMobile
          ? 'w-full min-h-[40vh]'
          : 'hidden md:flex w-full h-full overflow-hidden'
      )}
    >
      <div className="p-4 lg:p-6 border-b border-surface-container flex justify-between items-center flex-shrink-0">
        <div>
          <h2 className="text-[0.6875rem] font-black uppercase tracking-[0.15em] text-on-surface-variant">
            Buzz Timeline
          </h2>
        </div>
        <div className="text-[9px] font-bold uppercase tracking-widest text-on-surface-variant bg-surface-container px-2 py-1 rounded">
          {currentTime}
        </div>
      </div>
      <div
        className={cn(
          'p-4 lg:p-6 space-y-3',
          // Desktop: scroll internally, Mobile: expand naturally
          isMobile ? '' : 'flex-1 overflow-y-auto custom-scrollbar'
        )}
      >
        {results.length > 0 ? (
          results.map((result, index) => (
            <BuzzResultCard
              key={`${result.team_name}-${result.rank}-${index}`}
              result={result}
              rank={result.rank || index + 1}
            />
          ))
        ) : (
          <div className="text-center py-12 text-on-surface-variant">
            <div className="text-sm italic">No buzzes yet</div>
          </div>
        )}
      </div>
    </section>
  );
}

interface BuzzResultCardProps {
  result: BuzzResult;
  rank: number;
}

function BuzzResultCard({ result, rank }: BuzzResultCardProps) {
  const reactionTime = formatReactionTime(result.reaction_time_ms);
  const isYou = result.is_you;
  const isWinner = rank === 1;

  return (
    <div
      className={cn(
        'p-4 border rounded-lg',
        isYou
          ? 'bg-primary border-primary text-on-primary shadow-md'
          : 'bg-white border-surface-container',
        isWinner && !isYou ? 'ring-1 ring-primary/20' : ''
      )}
    >
      <div className="flex justify-between items-start mb-2 gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={cn(
              'text-[9px] font-black tracking-[0.1em]',
              isYou ? 'text-on-primary/80' : 'text-on-surface-variant'
            )}
          >
            {padNumber(rank)}
          </span>
          {isWinner && (
            <span
              className={cn(
                'text-[9px] font-black uppercase tracking-[0.1em] px-2 py-1 rounded',
                isYou ? 'bg-white/20 text-on-primary' : 'bg-primary/10 text-primary'
              )}
            >
              Winner
            </span>
          )}
          {isYou && (
            <span className="text-[9px] font-black uppercase tracking-[0.1em] bg-white/20 text-on-primary px-2 py-1 rounded">
              You
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              'min-w-0 text-base lg:text-lg font-black tracking-tight truncate',
              isYou ? 'text-on-primary' : 'text-on-surface'
            )}
            title={result.team_name}
          >
            {result.team_name}
          </div>
        </div>
        <div
          className={cn(
            'text-xl lg:text-2xl font-black tracking-tighter whitespace-nowrap shrink-0',
            isYou ? 'text-on-primary' : 'text-on-surface-variant'
          )}
        >
          {reactionTime}ms
        </div>
      </div>
    </div>
  );
}
