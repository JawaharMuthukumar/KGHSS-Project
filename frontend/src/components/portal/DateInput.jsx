/**
 * A date box that always reads DD/MM/YYYY. A plain <input type="date"> shows the phone/browser's own format
 * (MM/DD/YYYY on US-English phones), so the real input sits invisibly on top: tapping it still opens the
 * device's calendar picker, and the value stays "YYYY-MM-DD" like a normal date input.
 * `inline` keeps the box only as wide as its text (for filters next to other controls).
 */
export default function DateInput({ value, onChange, className = "", inline = false, placeholder = "DD/MM/YYYY", id, ...rest }) {
  const [y, m, d] = (value || "").split("-");
  const shown = value ? `${d}/${m}/${y}` : "";
  return (
    <span className={`relative ${inline ? "inline-block" : "block"}`}>
      <span aria-hidden="true" className={`${className} flex items-center justify-between gap-2 whitespace-nowrap ${shown ? "" : "text-navy/40"}`}>
        {shown || placeholder}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-navy/40 shrink-0">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </span>
      <input
        id={id}
        type="date"
        value={value}
        onChange={onChange}
        // Computers only open the picker from the calendar icon; open it from anywhere in the box
        onClick={(e) => {
          try {
            e.currentTarget.showPicker?.();
          } catch {
            // older browsers: the normal behaviour is fine
          }
        }}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        {...rest}
      />
    </span>
  );
}
