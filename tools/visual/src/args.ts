/** Command-line arguments shared by the harness's scripts. */

/** The value of `--<name>=<value>`, or undefined when the option isn't given. */
export const option = (args: string[], name: string): string | undefined =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** The number `--<name>=<number>` gives, or `fallback` when the option isn't given. */
export function numberOption(args: string[], name: string, fallback: number): number {
  const value = option(args, name);
  if (value === undefined) return fallback;
  const number = value.trim() === "" ? Number.NaN : Number(value);
  if (Number.isNaN(number)) throw new Error(`--${name}=${value}: expected a number`);
  return number;
}

/** The arguments that aren't options: fixture prefixes and file names. */
export const positional = (args: string[]): string[] => args.filter((a) => !a.startsWith("--"));

/** Where the playground serves the render page unless `--base` says otherwise. */
export const PLAYGROUND = "http://localhost:5180";
