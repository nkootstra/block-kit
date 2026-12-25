/**
 * The tick Slack draws left of a chosen row, in an inline list, a list of times and a multi-select's
 * dialog. Our own drawing at the size of Slack's: a 1.5 stroke in a box of 20 units, 15px wide.
 */
export function SelectCheck() {
  return (
    <svg
      className="sbk-select__check"
      viewBox="0 0 20 20"
      width="15"
      height="15"
      aria-hidden="true"
    >
      <path
        d="M5.8 10.75L8.1 14.05L14.2 6.85"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
