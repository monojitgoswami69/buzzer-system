import { config } from '@/config';

interface TeamNameInputProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}

export function TeamNameInput({ value, onChange, onBlur }: TeamNameInputProps) {
  return (
    <div className="mb-6 md:mb-8">
      <label
        htmlFor="teamNameInput"
        className="block text-xs md:text-sm font-bold uppercase tracking-widest text-on-surface-variant mb-3"
      >
        Team Name
      </label>
      <input
        type="text"
        id="teamNameInput"
        placeholder="Enter your team name"
        maxLength={config.maxTeamNameLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className="w-full px-4 md:px-6 py-3 md:py-4 text-center text-base md:text-lg font-bold border-2 border-surface-container rounded-xl focus:outline-none focus:border-primary transition-all"
      />
    </div>
  );
}
