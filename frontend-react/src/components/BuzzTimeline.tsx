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
        // Desktop: fixed width, fill available height, internal scroll
        // Mobile: full width, natural height (no overflow hidden)
        isMobile
          ? 'w-full min-h-[40vh]'
          : 'hidden md:flex md:w-48 lg:w-64 xl:w-80 md:h-full md:overflow-hidden'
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
            <BuzzResultCard key={result.client_id} result={result} rank={index + 1} />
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

  if (rank === 1) {
    return (
      <div className="bg-primary p-4 text-on-primary rounded-lg shadow-md">
        <div className="flex justify-between items-start mb-2">
          <span className="text-[9px] font-black uppercase tracking-[0.1em] opacity-80">
            Winner
          </span>
        </div>
        <div className="flex justify-between items-end">
          <div className="text-lg font-black tracking-tight">{result.team_name}</div>
          <div className="text-2xl font-black tracking-tighter">{reactionTime}ms</div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white p-4 border border-surface-container rounded-lg">
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-3">
          <span className="text-[9px] font-black text-on-surface-variant">
            {padNumber(rank)}
          </span>
          <div className="text-sm font-bold tracking-tight text-on-surface">
            {result.team_name}
          </div>
        </div>
        <div className="text-sm font-black tracking-tight text-on-surface-variant">
          {reactionTime}ms
        </div>
      </div>
    </div>
  );
}
