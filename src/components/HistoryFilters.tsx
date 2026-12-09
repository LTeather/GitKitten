import { X } from 'lucide-react';
import { useMemo } from 'react';
import { authorsOf, PERIODS } from '../historyFilter';
import type { Commit } from '../types';
import { ChoicePicker } from './ChoicePicker';

/** What the history filters are set to: an author's name, and days back from today. */
export interface FilterChoice {
  author: string;
  days: number;
}
export const NO_CHOICE: FilterChoice = { author: '', days: 0 };

/** Author and date pickers under the history heading. */
export function HistoryFilters({
  commits,
  value,
  onChange,
}: {
  commits: Commit[];
  value: FilterChoice;
  onChange: (value: FilterChoice) => void;
}) {
  const authors = useMemo(() => {
    const names = authorsOf(commits);
    // Keep the chosen one listed when the loaded history no longer shows it.
    return value.author && !names.includes(value.author) ? [value.author, ...names] : names;
  }, [commits, value.author]);
  return (
    <div className="history-filters" role="group" aria-label="Filter history">
      <ChoicePicker
        label="Author"
        value={value.author}
        choices={[
          { value: '', label: 'Any author' },
          ...authors.map((name) => ({ value: name, label: name })),
        ]}
        onChange={(author) => onChange({ ...value, author })}
      />
      <ChoicePicker
        label="Date"
        value={String(value.days)}
        choices={PERIODS.map((period) => ({ value: String(period.days), label: period.label }))}
        onChange={(days) => onChange({ ...value, days: Number(days) })}
      />
      {(value.author || value.days > 0) && (
        <button className="history-clear" onClick={() => onChange(NO_CHOICE)}>
          <X size={12} /> Clear filters
        </button>
      )}
    </div>
  );
}
