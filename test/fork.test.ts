// End to end on a local Anvil fork of X Layer mainnet: launches, trades, a token lock and its release, all built by
// the SDK and sent from Anvil's public test account. Nothing reaches mainnet. Run with ANVIL_RPC_URL set, e.g.
//   ANVIL_RPC_URL=http://127.0.0.1:8545 MOPSY_DEPLOYMENT=deployment.json npm run test:fork
// MOPSY must be deployed on the fork (mopsy-xlayer: ops/rehearse-mainnet.sh or DeployLocal). The test sets the bonding
// reference itself, as the factory owner. test/reference.test.ts checks a live reference separately.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestClient, createWalletClient, http, parseEther, parseEventLogs, publicActions, zeroAddress, type Address, type Hex } from "viem";
import {
  MOPSY,
  WOKB,
  bonding,
  buildLaunch,
  buildLaunchBonding,
  checkLaunchParams,
  curveBuy,
  xlayer,
  erc20Abi,
  fairLaunchFactoryAbi,
  getBondingProgress,
  getLaunchByToken,
  getLaunchMetadata,
  getLocks,
  minOut,
  poolBuyNative,
  quoteBuy,
  refBounds,
  releaseLock,
  startTickFor,
  type LaunchParams,
  type TxRequest,
} from "../src/index.ts";
import { skipFork as noDeployment } from "./deployment.ts";

const url = process.env.ANVIL_RPC_URL;
const skip = noDeployment || (!url && "ANVIL_RPC_URL not set");
const creator: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"; // Anvil's first default account (public test key)
// A fork fetches mainnet state on first touch: allow slow first calls.
const client = url ? createTestClient({ chain: xlayer, mode: "anvil", transport: http(url, { timeout: 120_000 }) }).extend(publicActions) : undefined;
const wallet = url ? createWalletClient({ chain: xlayer, account: creator, transport: http(url, { timeout: 120_000 }) }) : undefined;

async function send(t: TxRequest) {
  const hash = await wallet!.sendTransaction({ ...t, account: creator, chain: xlayer });
  const receipt = await client!.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, "success");
  return receipt;
}

const launched = (logs: { address: Address; data: Hex; topics: [Hex, ...Hex[]] | [] }[]) =>
  parseEventLogs({ abi: fairLaunchFactoryAbi, eventName: "Launched", logs })[0].args;

const base = (symbol: string): LaunchParams => ({
  name: `SDK fork test ${symbol}`,
  symbol,
  totalSupply: bonding.BONDING_SUPPLY,
  quote: WOKB,
  startTick: 0,
  buyFeeBps: 100,
  sellFeeBps: 300,
  rewardBps: 5_000,
  feeRecipient: creator,
  shareRecipient: zeroAddress,
  shareBps: 0,
  shareKind: 0,
  shareSocialId: 0n,
  lockBps: 10_000,
  lockDuration: 90 * 86_400,
  minTokensOut: 0n,
});

// Runs before the Direct test, which moves the fork's clock 90 days on.
test("bonding launch, then a curve buy that moves the progress", { skip }, async () => {
  // On X Layer mainnet Anvil's public test accounts carry EIP-7702 delegations: clear them on the fork.
  await client!.setCode({ address: creator, bytecode: "0x" });
  await client!.setBalance({ address: creator, value: parseEther("100") });
  // $3,000 at $88 per OKB, set by the factory owner (a Safe or a test account, impersonated).
  const read = <T>(functionName: "owner" | "refStartMcap") => client!.readContract({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName }) as Promise<T>;
  if ((await read<bigint>("refStartMcap")) === 0n) {
    const owner = await read<Address>("owner");
    await client!.impersonateAccount({ address: owner });
    await client!.setBalance({ address: owner, value: parseEther("1") });
    const hash = await createWalletClient({ chain: xlayer, account: owner, transport: http(url) }).writeContract({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName: "setRefStartMcap", args: [parseEther("1.875")] });
    assert.equal((await client!.waitForTransactionReceipt({ hash })).status, "success");
    await client!.stopImpersonatingAccount({ address: owner });
  }
  const ref = await read<bigint>("refStartMcap");
  const now = (await client!.getBlock()).timestamp;
  const p = { ...base("SDKB"), lockBps: 0, lockDuration: 0 };
  assert.deepEqual(checkLaunchParams(p, "bonding"), []);
  const { token } = launched((await send(buildLaunchBonding(p, refBounds(ref)))).logs);
  const launch = (await getLaunchByToken(client!, token))!;
  assert.equal(launch.mode, "bonding");
  assert.equal((await getBondingProgress(client!, token)).progress, 0);

  const q = await quoteBuy(client!, launch, parseEther("1"));
  assert.equal(q.venue, "curve");
  await send(curveBuy({ token, amountIn: parseEther("1"), minOut: q.amountOut, deadline: now + 600n }));
  const progress = await getBondingProgress(client!, token);
  assert.ok(progress.progress > 0 && progress.progress < 1);
  assert.equal(await client!.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [creator] }), q.amountOut);
});

test("Direct launch with a 90-day lock of the whole creator buy: locked, then unlocked and released", { skip }, async () => {
  // On X Layer mainnet Anvil's public test accounts carry EIP-7702 delegations: clear them on the fork.
  await client!.setCode({ address: creator, bytecode: "0x" });
  await client!.setBalance({ address: creator, value: parseEther("100") });
  const p = { ...base("SDKD"), startTick: startTickFor(50, 1e9, 18)! };
  const value = parseEther("0.1");
  assert.deepEqual(checkLaunchParams(p, "direct", value), []);
  const receipt = await send(buildLaunch(p, { value, metadata: { website: "https://example.com/", extra: [] } }));
  const { token, id } = launched(receipt.logs);

  const launch = (await getLaunchByToken(client!, token))!;
  assert.equal(launch.id, id);
  assert.equal(launch.mode, "direct");
  assert.ok(launch.lockedTokens > 0n);
  assert.equal((await getLaunchMetadata(client!, launch)).links?.website, "https://example.com/");

  let [lock] = await getLocks(client!, creator);
  assert.equal(lock.scheduleId, launch.lockScheduleId);
  assert.equal(lock.status, "locked");
  assert.equal(lock.releasable, 0n);
  assert.equal(lock.cliff, lock.end, "nothing before expiry, everything at it");

  // Trade in the new pool with an SDK-built router transaction.
  const q = await quoteBuy(client!, launch, parseEther("0.2"));
  const before = await client!.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [creator] });
  const now = (await client!.getBlock()).timestamp;
  await send(poolBuyNative(launch, { amountIn: parseEther("0.2"), minOut: minOut(q.amountOut, 50), deadline: now + 600n }));
  const after = await client!.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [creator] });
  assert.equal(after - before, q.amountOut);

  await client!.increaseTime({ seconds: 90 * 86_400 });
  await client!.mine({ blocks: 1 });
  [lock] = await getLocks(client!, creator);
  assert.equal(lock.status, "releasable");
  assert.equal(lock.releasable, launch.lockedTokens);
  await send(releaseLock(lock.scheduleId));
  [lock] = await getLocks(client!, creator);
  assert.equal(lock.status, "released");
});
