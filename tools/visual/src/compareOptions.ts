/**
 * What compare.ts's options change about a run: which browser flags it draws with, which baselines
 * it reads and writes, and which references it compares (`--sample`, then `--shard` of that).
 */
import type { LaunchOptions } from "playwright";
import { baselineFiles } from "./baseline";
import { launchOptions } from "./launch";
import { numberOption, option } from "./args";
import { sample } from "./sample";
import { shard } from "./shard";

export interface CompareOptions {
  hinting: boolean;
  launch: LaunchOptions;
  baselines: { visual: string; text: string };
  /** The references to compare, of those the prefixes kept. */
  select: (names: readonly string[]) => string[];
  /** How many references to compare at a time, each in a browser of its own (workers.ts). */
  workers: number;
  /** How many milliseconds one reference may take before it counts as failed. */
  timeout: number;
}

export function compareOptions(args: string[], platform: string, fixtures: string): CompareOptions {
  const hinting = args.includes("--hinting");
  const sampleSpec = option(args, "sample");
  const shardSpec = option(args, "shard");
  const workers = numberOption(args, "workers", 1);
  if (!Number.isInteger(workers) || workers < 1)
    throw new Error(`--workers takes a whole number of 1 or more, not "${workers}"`);
  return {
    hinting,
    launch: launchOptions({ hinting }),
    baselines: baselineFiles(fixtures, platform, { hinting }),
    select: (names) => shard(sample(names, sampleSpec), shardSpec),
    workers,
    timeout: numberOption(args, "timeout", 120) * 1000,
  };
}
