/** The tick Slack draws left of a multi-select's chosen row, in an inline list and in its dialog. */
export function SelectCheck() {
  return (
    <svg
      className="sbk-select__check"
      viewBox="0 0 16 22"
      width="16"
      height="22"
      aria-hidden="true"
    >
      <path
        d="M4.5 11.2 7 13.7l4.5-5.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
