#!/usr/bin/env node
import { main } from "../src/cli.mjs";

try {
  await main(process.argv.slice(2));
} catch (e) {
  console.error(`waste: ${e.message}`);
  process.exitCode = 1;
}
