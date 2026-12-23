"use client";

type RecallDateFieldProps = {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
};

/** Keep the real native date picker, but render its value as ordinary text.
 * iOS WebKit lays out its internal date segments independently of flex alignment.
 */
export function CheckPhoneRecallDateField({ label, value, disabled, onChange }: RecallDateFieldProps) {
  const displayDate = value.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, "$1年$2月$3日");
  return (
    <label className="cp-batch-date-row">
      <span className="cp-batch-date-label">{label}</span>
      <span className="cp-batch-date-value" data-empty={!value} aria-hidden="true">
        {displayDate || "选择日期"}
      </span>
      <input type="date" className="cp-batch-date" aria-label={label}
        value={value} disabled={disabled} onChange={event => onChange(event.target.value)} />
    </label>
  );
}
