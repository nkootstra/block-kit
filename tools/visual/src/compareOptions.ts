/**
 * What compare.ts's options change about a run: which browser flags it draws with, which baselines
 * it reads and writes, and which references it compares (`--sample`, then `--shard` of that).
 */
import type { LaunchOptions } from "playwright";
import { baselineFiles } from "./baseline";
import { launchOptions } from "./launch";
import { option } from "./args";
import { sample } from "./sample";
import { shard } from "./shard";

export interface CompareOptions {
  hinting: boolean;
  launch: LaunchOptions;
  baselines: { visual: string; text: string };
  /** The references to compare, of those the prefixes kept. */
  select: (names: readonly string[]) => string[];
}

export function compareOptions(args: string[], platform: string, fixtures: string): CompareOptions {
  const hinting = args.includes("--hinting");
  const sampleSpec = option(args, "sample");
  const shardSpec = option(args, "shard");
  return {
    hinting,
    launch: launchOptions({ hinting }),
    baselines: baselineFiles(fixtures, platform, { hinting }),
    select: (names) => shard(sample(names, sampleSpec), shardSpec),
  };
}
