import { defineChain } from "viem";
/** X Layer mainnet. The public RPC is free and needs no key; pass your own transport for heavier use. */
export const xlayer = defineChain({
    id: 196,
    name: "X Layer",
    nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
    rpcUrls: { default: { http: ["https://rpc.xlayer.tech"] } },
    blockExplorers: { default: { name: "X Layer explorer", url: "https://www.oklink.com/xlayer" } },
    contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});
// NOT DEPLOYED: MOPSY has no contracts on X Layer mainnet yet. Filled from mopsy-xlayer's deployments/196*.json then.
const deployed = {};
/** Point the SDK at a deployment: a local fork, or a mainnet one newer than this package. Merges into the current one.
 * A different factory needs its own hook and curve: give the three together. */
export function configure(d) {
    for (const [now, next] of [[deployed, d], [deployed.v3, d.v3]])
        if (next?.factory && now?.factory && next.factory !== now.factory && !(next.hook && next.bondingCurve))
            throw new Error("configure(): a new factory needs its hook and bondingCurve too");
    Object.assign(deployed, d, { v3: { ...deployed.v3, ...d.v3 } });
}
const need = (k) => {
    const v = deployed[k];
    if (v === undefined)
        throw new Error(`MOPSY is not deployed on X Layer yet: no ${k} (set it with configure())`);
    return v;
};
/** The deployment in use. Reading an address that isn't known throws instead of returning something made up. */
export const MOPSY = {
    get startBlock() { return need("startBlock"); },
    get factory() { return need("factory"); },
    get hook() { return need("hook"); },
    get bondingCurve() { return need("bondingCurve"); },
    get lpLocker() { return need("lpLocker"); },
    get vestingVault() { return need("vestingVault"); },
    get socialFeeVault() { return need("socialFeeVault"); },
    get protocolFeeVault() { return need("protocolFeeVault"); },
    get tokenLocker() { return need("tokenLocker"); },
    get tokenLockerImplementation() { return need("tokenLockerImplementation"); },
    get mopsyToken() { return need("mopsyToken"); },
    /** Empty until V3 is deployed: the V3 functions then throw unless given addresses (`{ factory }`, `{ curve }`, `{ hook }`). */
    get v3() { return deployed.v3 ?? {}; },
};
/** Uniswap v4 on X Layer, and the quote asset. */
export const UNISWAP = {
    poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
    positionManager: "0xcF1EAFC6928dC385A342E7C6491d371d2871458b",
    stateView: "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990",
    quoter: "0x8928074CA1b241D8Ec02815881c1Af11E8bC5219",
    /** Universal Router 2.1.2. The older one Uniswap also lists takes another swap layout and reverts on this SDK's calls. */
    universalRouter: "0x1cd182C94fcF42277B80DBB9060F88024809E61E",
    permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
};
export const WOKB = "0xe538905cf8410324e03A5A23C1c177a474D59b2b";
export const explorerUrl = (kind, value) => `https://www.oklink.com/xlayer/${kind}/${value}`;
