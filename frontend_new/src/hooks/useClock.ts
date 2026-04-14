import { useEffect, useState } from 'react';
import { getCurrentTimeString } from '@/lib/utils';

/**
 * Hook that provides current time string, updated every second
 */
export function useClock(): string {
  const [time, setTime] = useState(getCurrentTimeString);

  useEffect(() => {
    const interval = setInterval(() => {
      setTime(getCurrentTimeString());
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  return time;
}
