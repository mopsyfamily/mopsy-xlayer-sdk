import { getAddress } from "viem";
import { bondingCurveAbi, erc20Abi, fairLaunchFactoryAbi, launchTokenAbi, quoterAbi, stateViewAbi, vestingVaultAbi } from "./abi.js";
import { GRADUATED, TRADING, saleProgress, salePrice, supplySold } from "./bonding.js";
import { MOPSY, UNISWAP } from "./chain.js";
import { decodeLinks } from "./metadata.js";
import { poolKey, priceFromSqrt } from "./pool.js";
const toLaunch = (id, r) => ({ id, mode: r.bonding ? "bonding" : "direct", ...r });
export const getLaunchCount = (client) => client.readContract({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName: "launchCount" });
export async function getLaunch(client, id) {
    const r = await client.readContract({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName: "getLaunch", args: [id] });
    return toLaunch(id, r);
}
/** The launch of a token, or undefined if it isn't a MOPSY launch (launchIdOf returns id + 1, 0 for none). */
export async function getLaunchByToken(client, token) {
    const idPlusOne = await client.readContract({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName: "launchIdOf", args: [token] });
    return idPlusOne === 0n ? undefined : getLaunch(client, idPlusOne - 1n);
}
/**
 * Token discovery: every launch with its name, symbol and supply, newest first, in a few multicalls.
 */
export async function listLaunches(client, opts = {}) {
    const count = await getLaunchCount(client);
    const ids = Array.from({ length: Number(count) }, (_, i) => count - 1n - BigInt(i));
    const raws = await client.multicall({
        contracts: ids.map((id) => ({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, functionName: "getLaunch", args: [id] })),
        allowFailure: false,
    });
    let launches = raws.map((r, i) => toLaunch(ids[i], r));
    if (opts.limit !== undefined)
        launches = launches.slice(0, opts.limit);
    const meta = await client.multicall({
        contracts: launches.flatMap((l) => [
            { address: l.token, abi: erc20Abi, functionName: "name" },
            { address: l.token, abi: erc20Abi, functionName: "symbol" },
            { address: l.token, abi: erc20Abi, functionName: "totalSupply" },
        ]),
        allowFailure: false,
    });
    return launches.map((l, i) => ({
        ...l,
        name: meta[i * 3],
        symbol: meta[i * 3 + 1],
        totalSupply: meta[i * 3 + 2],
    }));
}
/** Blocks per eth_getLogs request. A dedicated RPC answers 10,000; X Layer's public ones 100. */
const LOG_RANGE = 10000n;
/** getLogs over a block range, 8 windows at a time. A failed window goes on with half its size, down to 64 blocks. An
 *  endpoint that narrow is refused more than a day of history: it would take thousands of rate-limited requests. */
export async function logsIn(get, from, to) {
    const parts = [];
    let range = LOG_RANGE;
    let next = from;
    const worker = async () => {
        while (next <= to) {
            const start = next;
            const end = start + range - 1n < to ? start + range - 1n : to;
            next = end + 1n;
            for (let a = start; a <= end;) {
                if (range < 1000n && to - from > 90000n)
                    throw new Error("This range is too long for the X Layer RPC in use: use a dedicated one.");
                const b = a + range - 1n < end ? a + range - 1n : end;
                try {
                    parts.push({ at: a, logs: await get(a, b) });
                    a = b + 1n;
                }
                catch (e) {
                    const size = b - a + 1n;
                    if (size < 64n)
                        throw e;
                    if (range > size / 2n)
                        range = size / 2n;
                }
            }
        }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    return parts.sort((x, y) => (x.at < y.at ? -1 : 1)).flatMap((p) => p.logs);
}
/**
 * The launch's metadata (links, description, image, valuation preset), read from its launch transaction's calldata
 * and re-validated. Undefined when the creator published none.
 */
export async function getLaunchMetadata(client, launch) {
    const head = await client.getBlockNumber();
    const logs = await logsIn((fromBlock, toBlock) => client.getContractEvents({ address: MOPSY.factory, abi: fairLaunchFactoryAbi, eventName: "Launched", args: { id: launch.id }, fromBlock, toBlock }), MOPSY.startBlock, head);
    if (!logs.length)
        throw new Error(`no Launched event for launch ${launch.id}`);
    const txHash = logs[0].transactionHash;
    const tx = await client.getTransaction({ hash: txHash });
    return { txHash, links: decodeLinks(tx.input) };
}
/** BondingCurve.saleOf(token): the curve, reserves, fees and state of a bonding launch. */
export async function getSale(client, token) {
    const s = await client.readContract({ address: MOPSY.bondingCurve, abi: bondingCurveAbi, functionName: "saleOf", args: [token] });
    return s;
}
/** Where a bonding launch stands: progress to graduation (0–1), share of supply sold, curve price (WOKB per token). */
export async function getBondingProgress(client, token) {
    const sale = await getSale(client, token);
    return {
        sale,
        state: sale.state === TRADING ? "trading" : sale.state === GRADUATED ? "graduated" : "pending graduation",
        progress: saleProgress(sale),
        supplySold: supplySold(sale),
        price: salePrice(sale),
    };
}
/** Live pool price, quote per token (human units), from the PoolManager through StateView. */
export async function getPoolPrice(client, launch) {
    const [sqrtPriceX96] = await client.readContract({ address: UNISWAP.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [launch.poolId] });
    if (sqrtPriceX96 === 0n)
        throw new Error("pool not initialized");
    return priceFromSqrt(sqrtPriceX96, launch.token.toLowerCase() < launch.quote.toLowerCase(), 18);
}
/** Where a launch trades right now: on its curve (bonding, before graduation) or in its Uniswap v4 pool. */
export async function venueOf(client, launch) {
    if (!launch.bonding)
        return "pool";
    const sale = await getSale(client, launch.token);
    return sale.state === GRADUATED ? "pool" : "curve";
}
/**
 * Tokens out for `quoteIn` WOKB (or OKB). Curve: BondingCurve.quoteBuy, fee included and capped at graduation.
 * Pool: Uniswap's V4Quoter, which runs the real swap through the hook (trading fee and 1% LP fee included).
 */
export async function quoteBuy(client, launch, quoteIn) {
    if ((await venueOf(client, launch)) === "curve") {
        const [out, spent] = await client.readContract({ address: MOPSY.bondingCurve, abi: bondingCurveAbi, functionName: "quoteBuy", args: [launch.token, quoteIn] });
        const sale = await getSale(client, launch.token);
        return { venue: "curve", amountOut: out, fee: (spent * BigInt(sale.buyFeeBps)) / 10000n, graduates: sale.t - out === sale.curve.tGrad };
    }
    const key = poolKey(launch);
    const zeroForOne = key.currency0.toLowerCase() === launch.quote.toLowerCase();
    const { result } = await client.simulateContract({
        address: UNISWAP.quoter,
        abi: quoterAbi,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey: key, zeroForOne, exactAmount: quoteIn, hookData: "0x" }],
    });
    return { venue: "pool", amountOut: result[0] };
}
/** WOKB (or OKB) out for selling `tokensIn`, after every fee. */
export async function quoteSell(client, launch, tokensIn) {
    if ((await venueOf(client, launch)) === "curve") {
        const out = await client.readContract({ address: MOPSY.bondingCurve, abi: bondingCurveAbi, functionName: "quoteSell", args: [launch.token, tokensIn] });
        return { venue: "curve", amountOut: out };
    }
    const key = poolKey(launch);
    const zeroForOne = key.currency0.toLowerCase() === launch.token.toLowerCase();
    const { result } = await client.simulateContract({
        address: UNISWAP.quoter,
        abi: quoterAbi,
        functionName: "quoteExactInputSingle",
        args: [{ poolKey: key, zeroForOne, exactAmount: tokensIn, hookData: "0x" }],
    });
    return { venue: "pool", amountOut: result[0] };
}
/** The smallest acceptable output for a quote and a slippage tolerance in basis points. */
export const minOut = (amountOut, slippageBps) => (amountOut * BigInt(10_000 - slippageBps)) / 10000n;
/**
 * Token locks paying `beneficiary` (VestingVault schedules: the creator's locked launch buy). Found from the vault's
 * ScheduleCreated events, then read live. `now` (unix seconds) defaults to the latest block's time.
 */
export async function getLocks(client, beneficiary, now) {
    const head = await client.getBlock();
    const at = now ?? head.timestamp;
    const created = await logsIn((fromBlock, toBlock) => client.getContractEvents({ address: MOPSY.vestingVault, abi: vestingVaultAbi, eventName: "ScheduleCreated", args: { beneficiary }, fromBlock, toBlock }), MOPSY.startBlock, head.number);
    if (!created.length)
        return [];
    const ids = created.map((l) => l.args.id);
    const reads = await client.multicall({
        contracts: ids.flatMap((id) => [
            { address: MOPSY.vestingVault, abi: vestingVaultAbi, functionName: "getSchedule", args: [id] },
            { address: MOPSY.vestingVault, abi: vestingVaultAbi, functionName: "releasable", args: [id] },
        ]),
        allowFailure: false,
    });
    return ids.map((scheduleId, i) => {
        const s = reads[i * 2];
        const releasable = reads[i * 2 + 1];
        const status = s.released >= s.total ? "released" : releasable > 0n || at >= s.cliff ? "releasable" : "locked";
        return { scheduleId, ...s, token: getAddress(s.token), releasable, status };
    });
}
/** Holder rewards a wallet can claim from a launch token now (in the quote asset, WOKB). */
export const getClaimableRewards = (client, token, holder) => client.readContract({ address: token, abi: launchTokenAbi, functionName: "claimable", args: [holder] });
