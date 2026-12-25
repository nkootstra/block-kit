import type { gfm } from "micromark-extension-gfm";

type Extension = ReturnType<typeof gfm>;
type Construct = Exclude<NonNullable<Extension["flow"]>[string], undefined | unknown[]>;
type State = ReturnType<Construct["tokenize"]>;

const DASH = 45;
const isLineEnd = (code: number | null) => code !== null && code < -2;
const isSpace = (code: number | null) => code === -2 || code === -1 || code === 32;

/** The next line, when it is in the same quote or list item and has text. */
const nextLine: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    const start: State = (code) => {
      if (!isLineEnd(code)) return nok(code);
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      return after;
    };
    const after: State = (code) => {
      if (this.parser.lazy[this.now().line]) return nok(code);
      if (!isSpace(code)) return text(code);
      effects.enter("linePrefix");
      return prefix(code);
    };
    const prefix: State = (code) => {
      if (isSpace(code)) {
        effects.consume(code);
        return prefix;
      }
      effects.exit("linePrefix");
      return text(code);
    };
    const text: State = (code) => (code === null || isLineEnd(code) ? nok(code) : ok(code));
    return start;
  },
};

/**
 * A block that starts with `<!--`. In markdown it runs to the line with its `-->`, or without one to
 * the end of the text. In Slack it also ends at a blank line (extra/fidelity/markdown/comments).
 */
const comment: Construct = {
  name: "comment",
  concrete: true,
  tokenize(effects, ok, nok) {
    const interrupts = this.interrupt;
    /** The dashes read right before this character: two and a `>` close the comment. */
    let dashes = 0;
    const opening = [60, 33, DASH, DASH];
    let read = 0;

    const start: State = (code) => {
      effects.enter("htmlFlow");
      effects.enter("htmlFlowData");
      return open(code);
    };
    const open: State = (code) => {
      if (read === opening.length) {
        if (interrupts) return ok(code);
        // `<!-->` closes too.
        dashes = 2;
        return inside(code);
      }
      if (code !== opening[read]) return nok(code);
      read += 1;
      effects.consume(code);
      return open;
    };
    const inside: State = (code) => {
      if (code === null || isLineEnd(code)) {
        effects.exit("htmlFlowData");
        return effects.check(nextLine, lineEnding, end)(code);
      }
      const closes = dashes >= 2 && code === 62;
      dashes = code === DASH ? dashes + 1 : 0;
      effects.consume(code);
      return closes ? closed : inside;
    };
    const lineEnding: State = (code) => {
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      dashes = 0;
      return line;
    };
    const line: State = (code) => {
      effects.enter("htmlFlowData");
      return inside(code);
    };
    const closed: State = (code) => {
      if (code === null || isLineEnd(code)) {
        effects.exit("htmlFlowData");
        return end(code);
      }
      effects.consume(code);
      return closed;
    };
    const end: State = (code) => {
      effects.exit("htmlFlow");
      return ok(code);
    };
    return start;
  },
};

/** Ends a comment where Slack does. */
export const COMMENTS: Extension = { flow: { 60: comment } };
