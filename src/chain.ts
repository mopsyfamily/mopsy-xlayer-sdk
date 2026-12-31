import { defineChain, type Address, type Chain } from "viem";

/** X Layer mainnet. The public RPC is free and needs no key; pass your own transport for heavier use. */
export const xlayer: Chain = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "X Layer explorer", url: "https://www.oklink.com/xlayer" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

/** Every address of a MOPSY deployment on X Layer, and the block of its first contract. `v3` is TOKEN/MOPSY. */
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

/** MOPSY V2 on X Layer mainnet, from mopsy-xlayer's deployments/196*.json. No MOPSY token yet, and no V3: reading those throws. */
export const MAINNET = {
  startBlock: 79938932n,
  factory: "0xCb578a03efE1375479D75373a4fd9637dBaBb50B",
  hook: "0x3241C0f699de31C4d1537bc9D1d2B57e1b5de0Cc",
  bondingCurve: "0x761e4AE29C894BEfa367026C733e9e91B3EEcdcB",
  lpLocker: "0xFA58b110363fAE2fc6632c97C2d5878d97BC8d62",
  vestingVault: "0x47Be29D80b28D451cb6ACe3828DF4dB94e9245F6",
  socialFeeVault: "0x3A6d7F123B7170Aaf8F716d71D733c821fbA9Ef7",
  protocolFeeVault: "0x814E8170dADE0C76a9D47a31EFFe47687Dc5cE6a",
  tokenLocker: "0x0553779B1A993e20b81d8B1a3360d84D305Ce41F",
  tokenLockerImplementation: "0x52E181b71031eAdB6EB94B0c715b5106Ef4df6F8",
} as const satisfies Partial<Deployment>;

let deployed: Partial<Deployment> = { ...MAINNET };

/** Point the SDK at another deployment, such as a local fork. Merges into the current one. A different factory needs its
 * own hook and curve: give the three together. The old factory's other addresses are dropped, never mixed in. */
export function configure(d: Partial<Deployment>): void {
  for (const [now, next] of [[deployed, d], [deployed.v3, d.v3]] as const)
    if (next?.factory && now?.factory && next.factory !== now.factory && !(next.hook && next.bondingCurve))
      throw new Error("configure(): a new factory needs its hook and bondingCurve too");
  const { tokenLocker, tokenLockerImplementation, mopsyToken } = deployed; // belong to no factory
  const base = d.factory && d.factory !== deployed.factory ? { tokenLocker, tokenLockerImplementation, mopsyToken } : deployed;
  deployed = { ...base, ...d, v3: { ...deployed.v3, ...d.v3 } };
}

const need = <K extends keyof Deployment>(k: K): Deployment[K] => {
  const v = deployed[k];
  if (v === undefined) throw new Error(`this MOPSY deployment has no ${k} (set it with configure())`);
  return v as Deployment[K];
};

/** The deployment in use: X Layer mainnet unless configure() changed it. Reading an address that isn't known throws instead of returning something made up. */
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
} as const satisfies Record<string, Address>;

export const WOKB: Address = "0xe538905cf8410324e03A5A23C1c177a474D59b2b";

export const explorerUrl = (kind: "address" | "tx" | "token", value: string) => `https://www.oklink.com/xlayer/${kind}/${value}`;
