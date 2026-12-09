import { ChoicePicker } from './ChoicePicker';
import type { Template } from '../types';

/** Choose one of the repository's templates to start a description from. */
export function TemplatePicker({
  templates,
  chosen,
  disabled,
  onChoose,
}: {
  templates: Template[];
  /** The name of the template in use, or empty for none. */
  chosen: string;
  disabled?: boolean;
  onChoose: (template: Template | null) => void;
}) {
  if (!templates.length) return null;
  return (
    <label>
      Template
      <ChoicePicker
        label="Template"
        value={chosen}
        disabled={disabled}
        onChange={(name) => onChoose(templates.find((item) => item.name === name) ?? null)}
        choices={[
          { value: '', label: 'No template' },
          ...templates.map((item) => ({
            value: item.name,
            label: item.about ? `${item.name}: ${item.about}` : item.name,
          })),
        ]}
      />
    </label>
  );
}
