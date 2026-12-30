// The bonding reference on X Layer mainnet today. Bonding launches revert once it is older than REF_MAX_AGE, until the
// owner renews it, so this fails while bonding launches are paused. It is kept apart from the fork tests, which set a
// reference of their own. Read-only. Set XLAYER_RPC_URL to use another node.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicClient, http } from "viem";
import { MOPSY, bonding, xlayer, fairLaunchFactoryAbi } from "../src/index.ts";
import { skip } from "./deployment.ts";

const client = createPublicClient({ chain: xlayer, transport: http(process.env.XLAYER_RPC_URL, { retryCount: 5 }) });
const read = (functionName: "refStartMcap" | "refUpdatedAt" | "REF_MAX_AGE" | "MIN_REF_START_MCAP" | "MAX_REF_START_MCAP") =>
  client.readContract({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName }) as Promise<bigint | number>;

test("the bonding reference is in bounds and fresh", { skip }, async () => {
  const [ref, updatedAt, maxAge, min, max, block] = await Promise.all([
    read("refStartMcap"), read("refUpdatedAt"), read("REF_MAX_AGE"), read("MIN_REF_START_MCAP"), read("MAX_REF_START_MCAP"), client.getBlock(),
  ]);
  assert.equal(Number(maxAge), bonding.REF_MAX_AGE);
  assert.ok(BigInt(ref) >= BigInt(min) && BigInt(ref) <= BigInt(max), "reference start market cap within the factory's bounds");
  const expires = BigInt(updatedAt) + BigInt(maxAge);
  const when = new Date(Number(expires) * 1000).toISOString();
  assert.ok(block.timestamp <= expires, `the reference expired at ${when}: bonding launches are paused until it is renewed`);
  console.log(`bonding reference ${ref} wei WOKB, valid until ${when}`);
});
