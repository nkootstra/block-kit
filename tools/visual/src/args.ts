/** Command-line arguments shared by the harness's scripts. */

/** The value of `--<name>=<value>`, or undefined when the option isn't given. */
export const option = (args: string[], name: string): string | undefined =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** The arguments that aren't options: fixture prefixes and file names. */
export const positional = (args: string[]): string[] => args.filter((a) => !a.startsWith("--"));

/** Where the playground serves the render page unless `--base` says otherwise. */
export const PLAYGROUND = "http://localhost:5180";
