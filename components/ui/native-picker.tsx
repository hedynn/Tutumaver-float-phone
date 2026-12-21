import type { ChangeEventHandler } from 'react';

// Native selects reserve room for the longest option on older Safari.
// Let the selected label size the control and wrap, keeping the native menu.
export function NativePicker({ options, value, onChange, ...props }: {
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: ChangeEventHandler<HTMLSelectElement>;
  'aria-label'?: string;
}) {
  const selected = options.find(item => item.value === value) ?? options[0];
  return (
    <span className="native-picker">
      <span aria-hidden="true">{selected?.label}</span>
      <select {...props} value={value} onChange={onChange}>
        {options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select>
    </span>
  );
}
