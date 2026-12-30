import { type Address, type Chain } from "viem";
/** X Layer mainnet. The public RPC is free and needs no key; pass your own transport for heavier use. */
export declare const xlayer: Chain;
/** Every address of a MOPSY deployment on X Layer, and the block just before it. `v3` is TOKEN/MOPSY. */
export type Deployment = {
    startBlock: bigint;
    factory: Address;
    hook: Address;
    bondingCurve: Address;
    lpLocker: Address;
    vestingVault: Address;
    socialFeeVault: Address;
    protocolFeeVault: Address;
    /** Standalone TokenLocker: any ERC-20, before or after a launch. Locks are clones of its implementation. */
    tokenLocker: Address;
    tokenLockerImplementation: Address;
    /** The official MOPSY token (a V2 launch, 18 decimals): the quote of every V3 launch. */
    mopsyToken: Address;
    v3: Partial<Record<"factory" | "hook" | "bondingCurve" | "lpLocker" | "vestingVault" | "socialFeeVault", Address>>;
};
/** Point the SDK at a deployment: a local fork, or a mainnet one newer than this package. Merges into the current one.
 * A different factory needs its own hook and curve: give the three together. */
export declare function configure(d: Partial<Deployment>): void;
/** The deployment in use. Reading an address that isn't known throws instead of returning something made up. */
export declare const MOPSY: {
    readonly startBlock: bigint;
    readonly factory: `0x${string}`;
    readonly hook: `0x${string}`;
    readonly bondingCurve: `0x${string}`;
    readonly lpLocker: `0x${string}`;
    readonly vestingVault: `0x${string}`;
    readonly socialFeeVault: `0x${string}`;
    readonly protocolFeeVault: `0x${string}`;
    readonly tokenLocker: `0x${string}`;
    readonly tokenLockerImplementation: `0x${string}`;
    readonly mopsyToken: `0x${string}`;
    /** Empty until V3 is deployed: the V3 functions then throw unless given addresses (`{ factory }`, `{ curve }`, `{ hook }`). */
    readonly v3: Partial<Record<"hook" | "factory" | "bondingCurve" | "lpLocker" | "vestingVault" | "socialFeeVault", `0x${string}`>>;
};
/** Uniswap v4 on X Layer, and the quote asset. */
export declare const UNISWAP: {
    readonly poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";
    readonly positionManager: "0xcF1EAFC6928dC385A342E7C6491d371d2871458b";
    readonly stateView: "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990";
    readonly quoter: "0x8928074CA1b241D8Ec02815881c1Af11E8bC5219";
    /** Universal Router 2.1.2. The older one Uniswap also lists takes another swap layout and reverts on this SDK's calls. */
    readonly universalRouter: "0x1cd182C94fcF42277B80DBB9060F88024809E61E";
    readonly permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3";
};
export declare const WOKB: Address;
export declare const explorerUrl: (kind: "address" | "tx" | "token", value: string) => string;
