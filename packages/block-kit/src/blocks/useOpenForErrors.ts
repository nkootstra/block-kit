import { createContext, useContext, useState } from "react";
import { useBlockKitConfig } from "../context";
import { own } from "../payloadValues";

/** A new object each time a modal is submitted or the app answers with errors. */
export const ErrorRoundContext = createContext<object | undefined>(undefined);

/**
 * Calls `open` when an input inside a collapsible block gets an error, which nobody would see
 * otherwise. Once per error and submission, so the person can close the block again.
 */
export function useOpenForErrors(inputIds: string[], open: () => void): void {
  const { errors } = useBlockKitConfig();
  const round = useContext(ErrorRoundContext);
  const inside = inputIds.flatMap((id) => {
    const error = own(errors, id);
    return error ? [JSON.stringify([id, error])] : [];
  });
  const [seen, setSeen] = useState<{ round: object | undefined; inside: string[] }>({
    round,
    inside: [],
  });
  if (seen.round === round && seen.inside.join() === inside.join()) return;
  setSeen({ round, inside });
  const known = seen.round === round ? seen.inside : [];
  if (inside.some((error) => !known.includes(error))) open();
}
