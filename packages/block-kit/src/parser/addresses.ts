/**
 * Addresses typed without `http://`: `example.com/a` and `name@example.com`. Slack links them by the
 * ending of the host, from a list of its own that is much shorter than the official one: `.dev` and `.zip`
 * aren't on it. The endings are the ones it linked out of all 1,435 (extra/section/domain-endings,
 * email-endings); what may stand around an address is from extra/section/domain-edges and
 * domain-edges-more.
 */

/** Endings of two letters, one after the other. */
const SHORT_ENDINGS =
  "acadaeafagaialamaoaqarasatauawaxazbabbbdbebfbgbhbibjbmbnbobrbsbtbwbybzcacccdcfcgchcickclcmcn" +
  "cocrcucvcwcxcyczdedjdkdmdzeceeegereseteufifjfkfmfofrgagdgegfggghgiglgmgngpgqgrgsgtgugwgyhkhm" +
  "hnhrhthuieiliminioiqirisitjejmjojpkekgkhkikmknkpkrkwkykzlalblclklrlsltlvlymcmemgmhmkmlmmmnmp" +
  "mqmrmsmtmumvmwmxmymznancnenfninlnonpnrnunzompapepfpgphpkpmpnprpsptpwqarerorsrurwsasbscsdsesg" +
  "siskslsmsnsrssstsusvsxsysztctdtftgthtjtktltmtntotrtttvtwtzuaugukusuyuzvavcvevgvivnwfwsytzazm" +
  "zw";
const LONG_ENDINGS =
  "aero app asia biz blog cat chat club com coop edu engineering fun gov help info int jobs " +
  "law life loan menu mil mobi museum net online org party post pro shop site space tel top " +
  "travel vip wtf xxx xyz";
/** Endings Slack links in an email, after `www.` and before a path, but not in `README.md`. */
const MORE_ENDINGS = "do id li lu ma md mo name ng pl sh so vu wang xin ye";

const HOST_ENDINGS = new Set([...(SHORT_ENDINGS.match(/../g) ?? []), ...LONG_ENDINGS.split(" ")]);
const ALL_ENDINGS = new Set([...HOST_ENDINGS, ...MORE_ENDINGS.split(" ")]);

const HOST_RE = /[\p{L}\p{M}\p{N}_+%-]+(?:\.[\p{L}\p{M}\p{N}_+%-]+)*/uy;
/** A port, or anything else Slack takes for one: `example.com:abc`. */
const PORT_RE = /[:;][\p{L}\p{M}\p{N}_.:;@+%-]*/uy;
const EMAIL_RE =
  /(mailto:)?[a-z\d_+-]+(?:\.[a-z\d_+-]+)*@(?:[a-z\d-]+\.)+([a-z]+)(?![\p{L}\p{N}_@]|\.[a-z\d])/iuy;

function matchAt(re: RegExp, text: string, i: number): RegExpExecArray | null {
  re.lastIndex = i;
  return re.exec(text);
}

/** The email that starts at `text[i]`, with its `mailto:` if it has one. */
export function emailAt(text: string, i: number, before: string | undefined): string {
  if (before !== undefined && !/[\s("'`]/.test(before)) return "";
  const match = matchAt(EMAIL_RE, text, i);
  // With `mailto:` any ending will do. Without it Slack wants the ending in small letters.
  return match && (match[1] || ALL_ENDINGS.has(match[2] as string)) ? match[0] : "";
}

/**
 * Finds the host, and port, that starts at an index of `text`. `after` is the mark that follows the
 * text when it is the inside of a formatted span: the `_` of `_example.com_` would belong to the host.
 */
export function hostFinder(
  text: string,
  after: string | undefined,
): (i: number, before: string | undefined) => string {
  // The last run of host characters it looked at. When all of it is no link, no part of it is one: in
  // `/sub.example.com` nothing links (extra/section/subdomain-edges). So one look is enough.
  let from = -1;
  let to = -1;
  return (i, before) => {
    if (i > from && i < to) return "";
    const isBlocked = before !== undefined && /[\p{L}\p{N}_+%/@]/u.test(before);
    // A host starts after the dashes before it: `-example.com`.
    if (text[i] === "-" && !isBlocked) return "";
    const host = matchAt(HOST_RE, text, i)?.[0];
    if (!host) return "";
    from = i;
    to = i + host.length;
    const next = text[to] ?? after;
    if (isBlocked || next === "@" || next === "_") return "";
    const parts = host.split(".");
    const ending = (parts.at(-1) as string).toLowerCase();
    const name = parts.at(-2);
    if (!name || !ALL_ENDINGS.has(ending)) return "";
    const isWww = /^www\./i.test(host) && parts.length > 2;
    if (!isWww && !HOST_ENDINGS.has(ending) && text[to] !== "/") return "";
    // `x.com` and `1.com` are no links, but Slack's list has `t.co`. That `www.x.com` is one is inferred.
    if (!isWww && name.length < 2 && host.toLowerCase() !== "t.co") return "";
    return host + (matchAt(PORT_RE, text, to)?.[0] ?? "");
  };
}
