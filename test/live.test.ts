// Read-only tests against X Layer mainnet through the public RPC. Nothing is sent: transactions are simulated with
// eth_call from an address whose OKB balance is overridden for the call. Set XLAYER_RPC_URL to use another node.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPublicClient, decodeFunctionResult, http, parseEther, type Address } from "viem";
import {
  MOPSY,
  tokenLockAbi,
  tokenLockerAbi,
  WOKB,
  bonding,
  bondingCurveAbi,
  curveBuy,
  xlayer,
  fairLaunchFactoryAbi,
  getBondingProgress,
  getLaunch,
  getLaunchByToken,
  getLaunchCount,
  getLaunchMetadata,
  getLocks,
  getPoolPrice,
  getSale,
  listLaunches,
  poolBuyNative,
  quoteBuy,
  quoteSell,
  venueOf,
} from "../src/index.ts";
import "./deployment.ts";

const client = createPublicClient({ chain: xlayer, transport: http(process.env.XLAYER_RPC_URL, { retryCount: 5 }) });
// The first launch of each mode. Tests that need one are skipped until it exists; on a fork, test/fork.test.ts creates both.
const launches = await listLaunches(client);
const curveLaunch = launches.findLast((l) => l.mode === "bonding")!;
const directLaunch = launches.findLast((l) => l.mode === "direct")!;
const noCurve = !curveLaunch && "no bonding launch yet";
const noDirect = !directLaunch && "no Direct launch yet";
const sim: Address = "0x00000000000000000000000000000000000B0b01";
const richSim = [{ address: sim, balance: parseEther("100") }];

test("the shipped mainnet addresses are the ones the live factory is wired to", async () => {
  const read = (functionName: "hook" | "bonding" | "locker" | "vault" | "socialVault" | "launchCount") =>
    client.readContract({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName }) as Promise<unknown>;
  assert.deepEqual(
    [await read("hook"), await read("bonding"), await read("locker"), await read("vault"), await read("socialVault")],
    [MOPSY.hook, MOPSY.bondingCurve, MOPSY.lpLocker, MOPSY.vestingVault, MOPSY.socialFeeVault],
  );
  assert.equal(BigInt(launches.length), await read("launchCount"));
  assert.equal(await getLaunchByToken(client, WOKB), undefined);
});

test("launch registry: ids, modes, and non-launches", { skip: noCurve || noDirect }, async () => {
  assert.equal(launches.length, Number(await getLaunchCount(client)));
  assert.equal(launches[0].id, BigInt(launches.length - 1), "newest first");
  assert.equal((await getLaunch(client, curveLaunch.id)).token, curveLaunch.token);
  const direct = await getLaunchByToken(client, directLaunch.token);
  assert.equal(direct?.id, directLaunch.id);
  assert.equal(direct?.pureFair, true);
  assert.equal(await getLaunchByToken(client, WOKB), undefined);
});

test("the SDK's curve math quotes exactly what BondingCurve.quoteBuy and quoteSell return", { skip: noCurve }, async () => {
  const sale = await getSale(client, curveLaunch.token);
  if (sale.state !== bonding.TRADING) return; // graduated since: covered by the pool tests
  for (const amount of [10n ** 15n, parseEther("0.37"), parseEther("2")]) {
    const local = bonding.quoteBuy(sale, amount);
    const [out, spent] = await client.readContract({ address: MOPSY.bondingCurve, abi: bondingCurveAbi, functionName: "quoteBuy", args: [curveLaunch.token, amount] });
    assert.equal(local.out, out);
    assert.equal(local.spent, spent);
  }
  // A sell can return at most what buyers put in: size it from the tokens the curve has sold.
  const sold = sale.curve.t0 - sale.t;
  if (sold > 1n) {
    const sellLocal = bonding.quoteSell(sale, sold / 2n);
    const sellChain = await client.readContract({ address: MOPSY.bondingCurve, abi: bondingCurveAbi, functionName: "quoteSell", args: [curveLaunch.token, sold / 2n] });
    assert.equal(sellLocal, sellChain);
  }
  assert.throws(() => bonding.quoteSell(sale, sold + 1n), /sell too large/);
});

test("bonding progress", { skip: noCurve }, async () => {
  const p = await getBondingProgress(client, curveLaunch.token);
  assert.ok(p.progress >= 0 && p.progress <= 1);
  assert.ok(p.supplySold >= 0 && p.supplySold < 0.81);
  assert.ok(p.price > 0);
});

test("a curve buy built by the SDK executes as quoted (simulated)", { skip: noCurve }, async () => {
  const launch = await getLaunch(client, curveLaunch.id);
  if ((await venueOf(client, launch)) !== "curve") return;
  const amountIn = parseEther("0.05");
  const q = await quoteBuy(client, launch, amountIn);
  const t = curveBuy({ token: curveLaunch.token, amountIn, minOut: q.amountOut, deadline: 2n ** 40n });
  const { data } = await client.call({ account: sim, ...t, stateOverride: richSim });
  const out = decodeFunctionResult({ abi: bondingCurveAbi, functionName: "buy", data: data! });
  assert.equal(out, q.amountOut);
  await assert.rejects(client.call({ account: sim, ...curveBuy({ token: curveLaunch.token, amountIn, minOut: q.amountOut + 1n, deadline: 2n ** 40n }), stateOverride: richSim }));
});

test("a pool buy built by the SDK fills at the quoter's price and not above it (simulated)", { skip: noDirect }, async () => {
  const launch = (await getLaunchByToken(client, directLaunch.token))!;
  assert.ok((await getPoolPrice(client, launch)) > 0);
  const amountIn = parseEther("0.05");
  const q = await quoteBuy(client, launch, amountIn);
  assert.equal(q.venue, "pool");
  assert.ok(q.amountOut > 0n);
  await client.call({ account: sim, ...poolBuyNative(launch, { amountIn, minOut: q.amountOut, deadline: 2n ** 40n }), stateOverride: richSim });
  await assert.rejects(
    client.call({ account: sim, ...poolBuyNative(launch, { amountIn, minOut: q.amountOut + 1n, deadline: 2n ** 40n }), stateOverride: richSim }),
  );
  // Sells are bounded by the WOKB real buyers left in the pool (a single-sided launch position): quote a small one.
  const sellAmount = launch.initialBuyTokens / 100n;
  const s = await quoteSell(client, launch, sellAmount);
  const back = await quoteBuy(client, launch, s.amountOut);
  assert.ok(s.amountOut > 0n && back.amountOut < sellAmount, "a round trip loses the fees");
});

test("launch metadata comes from the launch transaction", { skip: noDirect }, async () => {
  const m = await getLaunchMetadata(client, directLaunch);
  const receipt = await client.getTransactionReceipt({ hash: m.txHash });
  assert.equal(receipt.status, "success");
  assert.equal(receipt.to?.toLowerCase(), MOPSY.factory.toLowerCase());
});

test("locks: every launch lock is found for its creator", async () => {
  const locked = launches.filter((l) => l.lockedTokens > 0n);
  for (const l of locked) {
    const locks = await getLocks(client, l.creator);
    const lock = locks.find((x) => x.scheduleId === l.lockScheduleId);
    assert.ok(lock, `lock ${l.lockScheduleId} of launch ${l.id}`);
    assert.equal(lock.total, l.lockedTokens);
    assert.equal(lock.end, l.lockUntil);
  }
  assert.deepEqual(await getLocks(client, sim), []);
});

test("token locker: the deployed locker and its implementation are wired as built", async () => {
  const read = (address: Address, abi: typeof tokenLockerAbi | typeof tokenLockAbi, functionName: string) =>
    client.readContract({ address, abi, functionName } as never) as Promise<unknown>;
  assert.equal(await read(MOPSY.tokenLocker, tokenLockerAbi, "implementation"), MOPSY.tokenLockerImplementation);
  assert.equal(await read(MOPSY.tokenLocker, tokenLockerAbi, "MAX_LOCK"), 1460n * 86_400n);
  assert.equal(await read(MOPSY.tokenLockerImplementation, tokenLockAbi, "locker"), MOPSY.tokenLocker);
  assert.equal(await read(MOPSY.tokenLockerImplementation, tokenLockAbi, "token"), "0x0000000000000000000000000000000000000001");
});
