export function ExcalidrawIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {/* Pen nib pointing top-right */}
      <path d="M4.5 19.5 13 11l3-6.5L19.5 8 13 11" />
      <path d="m4.5 19.5 2.5-5.5L13 11" />
      <path d="m16 4.5 3.5 3.5" />
      <circle cx="15.5" cy="8.5" r="0.75" fill="currentColor" stroke="none" />
      {/* Crossed brush from top-left to bottom-right */}
      <path d="M4.5 4.5c2.2 0 4 1.3 4.7 3.2L10 9.5" />
      <path d="M4.5 4.5c0 2.2 1.3 4 3.2 4.7L9.5 10" />
      <path d="m14 14 5.5 5.5" />
      <path d="m15.5 12.5 4 4" />
    </svg>
  );
}
