import type { TransferProgress } from '../types';

/** "Receiving objects 45%", for next to the bar. */
export const transferText = ({ phase, percent }: TransferProgress) =>
  percent === null ? phase : `${phase} ${percent}%`;

/** How far Git is with the current step of a transfer; empty until it says. */
export function TransferBar({
  label,
  progress,
}: {
  label: string;
  progress: TransferProgress | null;
}) {
  const percent = progress?.percent ?? null;
  return (
    <div
      className="transfer-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      aria-valuetext={progress ? transferText(progress) : undefined}
    >
      <span style={{ width: `${percent ?? 0}%` }} />
    </div>
  );
}
