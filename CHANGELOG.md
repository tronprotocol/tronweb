Change Log
=========

__6.5.3__

## New Features

- Added `trx.waitForTransactionReceipt` with configurable confirmation depth, polling, and timeout. It retries transient request errors and can throw on execution failure.
- Typed-data hashing, signing, and verification accept a TIP-712 object with an explicit `primaryType` and optional `EIP712Domain` definition.

## Bug Fixes

- `transactionBuilder.alterTransaction` now leaves the caller's options unchanged, so reusing them applies the same expiration extension and encodes the memo only once.
- `utils.deserializeTx.deserializeTransaction` now preserves `public_free_asset_net_usage` and `public_latest_free_net_time` in TRC10 asset issuance transactions so reserialization retains the original bytes and txID.
- Reloading the output of `utils.ethersUtils.Interface.format()` or `format(true)` now preserves nonpayable constructor arguments so `encodeDeploy` can encode them.
- `utils.ethersUtils.Interface.format()` and `format(true)` now write tuple components only once, so functions and events survive reloading a human-readable ABI.
- `transactionBuilder.createSmartContract` and `Contract.new` now treat an omitted `inputs` field on a constructor as an empty array.
- `contract.method().send()` and `contract.write` ignore simulation flags so the transaction is validated before signing.
- `extendExpiration` and `addUpdateData` can be chained on unsigned transactions with `txLocal: true`.
- Removed the local clock check from `extendExpiration` and `alterTransaction` to prevent clock differences between the client and the chain from causing the SDK to reject expiration extensions.
- `trx.sendRawTransaction` (`trx.broadcast`) validates JSON transactions locally. It requires exactly one contract and accepts `raw_data.auths` only when omitted, `null`, or an empty array.
- `trx.getNodeInfo` and `trx.raw.getNodeInfo` types now match the HTTP response, including `peerList[].active`, a string `configNodeInfo.versionNum`, and a plain-object `cheatWitnessInfoMap`. The memory and deadlock detail fields are arrays, and the deadlock fields are deprecated as of java-tron v4.8.3.

## Changes

- `utils.ethersUtils.keccak256` and `utils.ethersUtils.pbkdf2` now use `ethereum-cryptography` and have independent registration and locking hooks.

## Dependencies and Environment

- Raised the Node.js requirement to `^22.24.0 || ^24.24.0 || >=26.15.1` to include the [December security fixes](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases) and the [Node.js 26 `JSON.parse()` fix](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).
- Updated runtime dependencies, including axios 1.21.1 and `ethereum-cryptography` 3.2.0, along with build, lint, and test tooling. Pinned patched transitive dependencies.

__6.5.2__

## Improvements

- Stricter validation of transactions returned by the node

  `triggerSmartContract` (and every `contract.method().send()` / `contract.write` call) and `newTxID` (`extendExpiration`, `alterTransaction`, `addUpdateData` without `txLocal`) now also check that the transaction returned by the fullNode has the requested contract type and holds exactly one contract. On the `newTxID` path the block header (`ref_block_bytes`, `ref_block_hash`, `expiration`, `timestamp`) must also match the submitted values, as `multiSign` already required. Rejections keep the existing errors (`Invalid transaction`, `Error generating a new transaction id.`).

  `utils.transaction.txCheckWithArgs` gains an optional fourth `expectedType` argument. Its three-argument form behaves as before, except that a transaction whose `raw_data.contract` does not hold exactly one entry now returns `false`: previously a missing or empty contract list threw a `TypeError`, and contracts beyond the first were ignored.

- `contract().at()` keeps the requested address

  `Contract.at(address)` now keeps the requested address on the instance (normalized to hex as before) and throws `Invalid contract address provided` when the node's answer describes a different address.

  `trx.getContract` now keys its cache by the hex form for both reads and writes (as does the eviction in `clearABI`), so a base58 address hits the cache on repeated calls instead of re-fetching. An answer that describes no contract (not deployed yet) is no longer cached, so polling for a freshly deployed contract on the same instance sees it once it lands.

- `TriggerSmartContract` transactions cannot carry both `data` and `function_selector` / `parameter`

  Rebuilding a `TriggerSmartContract` whose value sets `data` together with a non-empty `function_selector` or `parameter` now throws `Invalid TriggerSmartContract: data cannot be combined with function_selector or parameter`, which surfaces from `trx.sign`, `multiSign`, `ecRecover`, `utils.transaction.txCheck` and `txCheckWithArgs`. Transactions with only `data`, or only `function_selector` / `parameter`, are unaffected, as are empty-string values; transactions built by TronWeb or by the node carry `data` alone.

- `CreateSmartContract` outer fields are taken from the top level only

  When rebuilding a `CreateSmartContract` transaction, `owner_address`, `call_token_value` and `token_id` are now always read from the top level of the contract value, and same-named keys inside `new_contract` are ignored. Transactions built by TronWeb or by the node are unaffected.

- Typed data rejects struct names that collide with base types

  A struct named like an EIP-712 base type (e.g. `bool`, `uint256`) is ambiguous: it was encoded as the base type rather than as the struct. `signTypedData`, `verifyTypedData` and `hashTypedData` now reject such names, including malformed base-type look-alikes such as `uint7`.

## Bug Fixes

- Contract sends require an explicit broadcast acknowledgement

  `contract.write`, `contract.method().send()` and `contract().new()` now treat a broadcast as successful only when the node answers `result: true`. Previously anything without a `code` (or, on the `write` path, without `result: false`) counted as sent, so an empty or non-JSON body from a proxy, a `{ "Error": ... }` exception body from the node, or `{ "result": 0 }` returned a txID for a transaction that never reached the network. Such answers now throw with the node's `message`, `code` or `Error` text, or `Failed to broadcast transaction`. The error shapes are unchanged (`Error` with `.error` on `send()`, a plain `{ error, message }` object on `new()`), and `trx.sendRawTransaction` still returns the node's answer as is.

- Contract method arguments must match the ABI inputs in number

  `utils.abi.encodeParamsV2ByABI`, and with it `contract.method(...args)` and the `funcABIV2` / `parametersV2` options of `createSmartContract`, `triggerSmartContract`, `triggerConstantContract`, `triggerConfirmedConstantContract` and `estimateEnergy`, now throws `Invalid arguments provided: expected N arguments, got M` when the argument count differs from the function inputs, as `encodeFunctionData` already did. Previously missing trailing arguments were padded with `''`, so an omitted `string` was silently encoded as `""` and an omitted `bool` as `false`, and the call went through; other omitted types already failed with an encoder error. Code that relied on leaving trailing `string` / `bool` arguments out must now pass them explicitly.

- `createProposal` lists parameters in serialization order

  jspb serializes the `parameters` map sorted by key as a string (e.g. `1000`, `20`, `9`), while the node hashes the entries in the order the broadcast JSON lists them, so any other input order made the two txIDs differ and the node rejected the signature (`SIGERROR`). `createProposal` now sorts the parameters into the jspb order, and throws `Duplicate proposal parameter key <key>` on a repeated key instead of letting jspb collapse the entries into one.

- `TypedDataEncoder.getPayload` now exports message addresses as lowercase `41`-prefixed hex, like `domain.verifyingContract`, instead of lowercasing base58 addresses into invalid strings.

- `contract_address` moved from `Types.SignedTransaction` to `Types.CreateSmartContractTransaction`, the only transaction that carries it. TypeScript code reading it from a generic signed transaction may need a narrower type.

## Performance

- `dist/TronWeb.js` goes from 941,066 bytes in 6.5.1 to 791,622 bytes (232,073 to 185,405 bytes gzipped), from the changes below.

- The browser bundle ships a single copy of `@noble/curves` and `@noble/hashes`

  ethers pins older versions of both, so `dist/TronWeb.js` used to include two copies. They are now deduplicated, with a major-version check that fails the build if the two ever diverge. This alone saves about 30 KB (about 10.6 KB gzipped); the Node build is unchanged. Signing, recovery, message and typed-data signatures and BIP39 / BIP32 derivation produce byte-identical results.

- Only `isURL` is imported from `validator`, and only `satisfies` from `semver` (in `tronweb.ts` and `plugin.ts`), instead of the whole packages.

- `concat`, `id`, `getBytes`, `toUtf8Bytes` and `toUtf8String` are now local ports of the ethers v6 helpers, used by typed data, `Interface` and fragments. `utils.ethersUtils` still exports them with the same signatures, results and errors.

## Dependencies and Environment

- Node.js `^22.23.4 || ^24.22.1 || >=26.12.1` is now declared in `engines`. Node.js 20 is end-of-life and receives no fix for the October 2026 security releases, which include a Brotli decoder out-of-bounds write reachable through axios response decompression.
- `axios` bumped to 1.20.0; its dependency `follow-redirects` resolves to 1.16.2.
- Dev dependencies: `ts-loader` 9.6.2 (its dependency chain moves to `picomatch` 4, dropping `micromatch` and related packages), `vitest` / `@vitest/*` 4.1.12, `vite` 8.3.5, `fast-uri` 3.1.9, and refreshed transitive packages (`brace-expansion`, `source-map-js`, ...) to clear `npm audit` findings.
- `TronWeb.version` reports `6.5.2`.

__6.5.1__

## Improvements

- Inputs are validated and processed from a plain-data snapshot

  Several APIs now take a plain-data snapshot of their inputs at entry and use that snapshot consistently for validation and processing. Previously they read the caller's object several times, so a `Proxy` or a getter could show the validation one value and hand a different one to the signing or the request. An operation is now always carried out against the same input state it was validated against.

  Affected: `sign`, `multiSign`, `signTypedData` (incl. `_signTypedData`, `utils.typedData.signTypedData`), `ecRecover`, `newTxID` (incl. `extendExpiration`, `addUpdateData`), ABI loading in `Contract` (constructor, `loadAbi`, `at`), and `triggerSmartContract` / `triggerConstantContract` / `triggerConfirmedConstantContract` / `estimateEnergy` (both the options and the `parameters` argument). Contract method `.call()` / `.send()` and the `read` / `write` namespaces inherit the same behavior.

- Caller-provided objects are no longer modified

  - `sign` no longer appends to the transaction's `signature` array, and `multiSign` no longer writes `Permission_id`. Code that kept using the object it passed in must switch to the returned transaction.
  - `triggerConstantContract` / `triggerConfirmedConstantContract` / `estimateEnergy` no longer write internal flags into the options object, so a reused options object no longer carries them into later calls.
  - `Contract` no longer lowercases `type` / `stateMutability` in the caller's ABI, and `contract.abi` is now an internal copy. Edits made to the original ABI after loading no longer affect the contract instance.

- Input requirements

  Snapshotting preserves `bigint`, and `Uint8Array` where it was already supported (typed-data byte values such as `salt`, `bytes` arguments in `parameters` / `parametersV2`). Plain objects and arrays from another realm (an iframe, a `vm` context) are accepted like local ones.

  Inputs that are not plain data are now rejected: class instances, `Date`, functions, typed arrays outside the two cases above, circular references, and nesting deeper than 64 levels. A snapshot rejection is reported as `Invalid transaction provided`, `Invalid typed data`, `Invalid options provided`, `Invalid parameters provided` or `Invalid ABI provided`, followed by the reason and the path to the offending value (for example `Invalid options provided: unsupported Date at options.feeLimit`). The reason-and-path suffix is specific to the snapshot check. Other errors keep their existing messages: the transaction checks in `sign` / `multiSign` still throw a bare `Invalid transaction provided`, and ABI encoding, parameter validation and node-side errors are unchanged.

  For `signTypedData` / `verifyTypedData` (and `hashTypedData`) these requirements apply to `domain` and `types` only. The `value` argument is not restricted by type: it is walked along the type definitions, each field declared in `types` is read once and handed to the EIP-712 encoder as it is (a `Uint8Array` is copied), and only the encoder's own per-type checks apply to the leaves. Fields that `types` does not declare are ignored as before, whatever they hold — a `Date`, a class instance or a function there is not rejected.

__6.5.0__

## New Features

- Added `trx.raw` — chain reads without int64 precision loss

  Added a `tronWeb.trx.raw` namespace that mirrors the chain-reading methods of `trx` (`getBalance`, `getAccount`, `getBlock`, `getTransaction`, `getTransactionInfo`, `getAccountResources`, token / proposal / exchange queries, ...) but issues them as GET requests with `int64_as_string=true` (java-tron#6699). The node then serializes int64 / uint64 fields as JSON strings, so values above 2^53 - 1 (`Number.MAX_SAFE_INTEGER`) reach JavaScript without precision loss. Return types reflect this at compile time: int64 fields are typed (and arrive) as strings, via the new `Types.Int64AsString` / `Types.Precise64` mapped types.

  - `getCurrentBlock` / `getConfirmedCurrentBlock` are rerouted in raw mode to the flag-honoring `wallet/getblock?detail=true` / `walletsolidity/getblock?detail=true` (`getnowblock` ignores the flag).
  - Reads that cannot take the flag keep returning numbers in both modes: `getNodeInfo`, `listNodes`, `getBandwidthPrices`, `getEnergyPrices`, `getDelegatedResourceAccountIndexV2`, `getBrokerage` / `getUnconfirmedBrokerage`, the deprecated `getTransactionsToAddress` / `getTransactionsFromAddress` / `getTransactionsRelated`, `getSignWeight` / `getApprovedList`, and `getCurrentRefBlockParams` (feeds local transaction building and must stay on the number path).
  - Requirements and caveats: the connected node must run a java-tron build that includes #6699 — older nodes ignore the flag and keep returning (possibly precision-lossy) numbers. Responses read via `trx.raw` must not be fed back into transaction-consuming endpoints (`sendRawTransaction`, `getSignWeight`, ...): the node rejects string-encoded int64 fields in request bodies.
  - The plugin system cannot override the `raw` sub-module.

## Improvements

- `multiSign` verifies the transaction returned by `getSignWeight`

  When `multiSign` is called with a `permissionId` on a transaction that does not carry one yet, it refreshes the transaction through `getSignWeight` and previously adopted the fullNode's response unchecked. It now verifies that the returned transaction matches the one submitted (including the injected `Permission_id`) before signing, and throws `Invalid transaction provided` otherwise — a compromised or malicious fullNode can no longer substitute a different transaction for signing.

- Corrected `Types.Proposal` to match the node's JSON wire format

  `Proposal.state` is now typed as the enum-name string the node actually returns (`'PENDING' | 'DISAPPROVED' | 'APPROVED' | 'CANCELED'`) instead of a numeric enum, and `Proposal.parameters` as the `{ key, value }[]` array the node serializes instead of a key/value map. Runtime values are unchanged — the previous declarations did not match what `getProposal` / `listProposals` return; code type-checked against the old numeric `state` (e.g. `state === 2`) now fails to compile and should compare against the string form.

## Changes

- Migrated the test stack from mocha / karma / chai / nyc to Vitest 4 (node suite plus a headless-Playwright browser suite). Vitest runs the TypeScript test sources directly and provisions test accounts in its `globalSetup`, so the `build:test` / `newaccount` npm scripts are gone; `test`, `test:watch`, `coverage` and `test:browser` are the remaining test scripts.

__6.4.0__

## New Features

- Typed `read` / `write` contract namespaces

  Added contract.read and contract.write namespaces for type-safe, ergonomic access to contract methods. Functions are split by state mutability: view / pure (constant call) functions are exposed under contract.read, while state-changing functions are exposed under contract.write. When an ABI is declared as const, function names and argument types are checked at compile time.

  - Call as contract.read.methodName([arg0, arg1, ...], options) / contract.write.methodName([arg0, arg1, ...], options).
  - The write `account` option is a private key: its derived address owns and signs the transaction, so a write can be issued from a non-default signer — including on an instance with no default key. A value that is not a private key is rejected. Treat this value as secret. For reads, a `from` option sets the caller address directly (validated as an address).
  - Validation errors (argument count, signer, call value, account) are surfaced as promise rejections.
  - ABI functions literally named read or write remain callable via the legacy flat surface (handled through a proxy).
  - Each function is additionally exposed under its full selector, e.g. contract.read['balanceOf(address)'] / contract.write['transfer(address,uint256)']. The selector form pins that exact overload, so same-arity overloads can be addressed unambiguously. Note: namespaces now enumerate each method under both its bare name and its selector, so Object.keys / for…in over contract.read / contract.write return two entries per function.

- Added `utils.abi.encodeFunctionData`

  Added utils.abi.encodeFunctionData(funcABI, args) to build smart contract calldata (function selector + encoded parameters). Validates argument count and supports TRON-specific handling of trcToken (kept in the selector, encoded as `uint256`).

- Added `transactionBuilder.updateWitness`

  Added transactionBuilder.updateWitness(address, url, options) to create a WitnessUpdateContract transaction that updates a witness node URL. Validates the address and the URL format / length (≤ 256).

## Improvements

- Dropped `Buffer` in favor of `TextEncoder` / `TextDecoder`

  Replaced Buffer`-based encoding in `tronweb, utils/crypto, utils/abi and utils/ethersUtils with TextEncoder / TextDecoder for better cross-environment (browser) compatibility. The conversion is byte-for-byte equivalent to the previous behavior.

- `address.fromPrivateKey` accepts `0x`-prefixed private keys

  TronWeb.address.fromPrivateKey now strips a leading 0x from the private key before deriving the address, so a private key works whether or not it carries the 0x prefix.

## Changes

- Bump axios from 1.15.0 to 1.18.0.
- Bump dev dependency nyc to 18.
- Add overrides for ws (8.21.0) and serialize-javascript (7.0.5) to pin security-patched versions.
- build now runs the full build:all (esm, cjs, dist).

__6.3.0__

## New Features

- **Added `trx.getContractInfo`**

  Added `trx.getContractInfo(contractAddress)` method that retrieves detailed contract information via the `wallet/getcontractinfo` node API endpoint.

- **Extended `deserializeTx` with full contract type coverage**

  Added deserialization support for all remaining `TransactionBuilder` contract types via `raw_data_hex`:

  - Account: `AccountCreateContract`, `AccountUpdateContract`, `SetAccountIdContract`, `AccountPermissionUpdateContract`
  - Stake / Vote: `FreezeBalanceContract`, `UnfreezeBalanceContract`, `VoteWitnessContract`
  - Proposal: `ProposalCreateContract`, `ProposalApproveContract`, `ProposalDeleteContract`
  - Smart contract: `CreateSmartContract`, `UpdateSettingContract`, `UpdateEnergyLimitContract`, `ClearABIContract`
  - DEX: `ExchangeCreateContract`, `ExchangeInjectContract`, `ExchangeWithdrawContract`, `ExchangeTransactionContract`
  - `UpdateBrokerageContract`


## Improvements

- **Plugin restrictions**  

  - Added `PROTECTED_MODULES` to prevent plugins from overriding 2 modules: `transactionBuilder`, `plugin`.  
  - Added `PROTECTED_METHODS` to block plugins from overriding critical signing/key methods: `sign`, `signMessage`, `signMessageV2`, `signTransaction`, `signTypedData`, `multiSign`, `setPrivateKey`, `ecRecover`.  
  - ⚠️ Note: Plugin support will be removed in the next major version.

- **Bug fix**  

  - Corrected the return type of the `getDelegatedResourceV2` in `trx.ts` to consistently return an array.

## Changes

- Remove dev dependency @eslint/eslintrc.
- Bump serialize-javascript from 7.0.3 to 7.0.5.

__6.2.2__

## New Features

- Added `getCreate2Address`

  - Added support for `utils.address.getCreate2Address` utility method.

  - Enables deterministic contract address computation using CREATE2.

  - Useful for advanced contract deployment workflows and meta-deployment scenarios.

## Improvements

- Improvement in `decodeParams`

    - Replaced {} with Object.create(null) in decodeParams.

    - Prevents prototype pollution.

- Robust argument encoding in `encodeArgs`

  - Prevents valid falsy values from being incorrectly ignored.

  - Improves reliability of contract parameter encoding.

- Strict contract type validation in `contractJsonToProtobuf`

    - Now throws an explicit error when encountering unsupported contract.type.

    - Prevents silent failures during contract conversion.

    - Improves developer debugging experience.

__6.2.1__

## Changes

- Bump `axios` from v1.12.2 to v1.13.5
- Bump `webpack` from v5.98.0 to v5.105.2

__6.2.0__

## New Features

- **`trx.getNowWitnessList`**
  Added a new method to retrieve the witness list with real-time vote counts. This feature is available for JAVA-TRON v4.8.1 and above.

- **New deserialization support**  
  Added support for deserializing the following transaction types from `raw_data_hex`:

    - `TransferAssetContract`
    - `ParticipateAssetIssueContract`
    - `AssetIssueContract`
    - `UpdateAssetContract`

__6.1.1__

## Changes

- Remove dependency `jsonwebtoken`.
- Bump `validator` from v13.15.20 to v13.15.23.
- Address other audit issues.

__6.1.0__

## New Features

- **New deserialization support**  
  Added support for deserializing the following transaction types from `raw_data_hex`:

    - `TransferContract`
    - `WithdrawBalanceContract`
    - `WitnessCreateContract`

- **`trx.getCurrentRefBlockParams`**  
  Provides a method to retrieve the parameters required for transaction building. Users can pass these parameters to transaction constructors and customize the header information, making transaction creation more convenient.

- **`trx.signTypedData` alias**  
  Added `trx.signTypedData` as an alias pointing to the legacy `trx._signTypedData` method.

## Changes

- Removed `getHeaderInfo` from the `transactionBuilder` helper library. Use `trx.getCurrentRefBlockParams` instead.

- Moved the `deserializeTransaction` function from `utils/transaction` to `utils/deserializeTx` for better scalability and maintainability of future modules.

- Dependency updates:
    - `axios` upgraded from 1.11.0 to 1.12.2
    - `puppeteer` upgraded from 24.4.0 to 24.23.0

__6.0.4__

## New Features
- Improve type inference in `Contract` module when using typescript.
    - The `Contract` now infers method signatures based on the provided ABI.
    - To enable accurate inference, the ABI should be defined using the `as const` assertion or passed directly into tronWeb.contract().

## Change
- Change the return behavior of the `contract.new()` method.
    - Previously, this method mutated the current instance and used the ABI stored on the Tron blockchain, which proved to be unreliable. It now returns a new instance that uses the ABI provided in the options parameter.
- Export `GetEventResultOptions` and `EventResponse`.
- Allow using length as the value of the name field in the ABI, but you cannot use `result['length']` to read its value.
- Bump `axios` from 1.8.3 to 1.11.0, bump `eslint` from 9.22.0 to 9.31.0.

## Bug Fixes
- Fix the issue where `addUpdateData` treats numeric strings as numbers.[#629](https://github.com/tronprotocol/tronweb/issues/629)
    - Starting from TronWeb v6.0.4, `addUpdateData` will use `TronWeb.fromUtf8` to convert the provided data string—unless it starts with '0x'.
    - If the resulting data string has an odd length, a '0' will be prepended to ensure even length.

__6.0.3__
- Add support for deserializing 6 more transactions.
- Fix npm audit issues.
- Fix the error in the abi variable within `transactionBuilder.createSmartContract`.
- Export Method class.
- Add missing fields in internal_transactions.

__6.0.2__
- Bump axios from 1.7.4 to 1.8.3.
- Fix npm audit problems.

__6.0.1__
- Support deserialize TriggerSmartContract transaction by raw_data_hex.
- Replace `@tronweb3/google-protobuf` with `google-protobuf`.
- Fix some type errors and API return type compatibility issues.

__6.0.0__
- Fix [issue543](https://github.com/tronprotocol/tronweb/issues/543), replace type AxiosHeaders with InstanceType<typeof AxiosHeaders>.
- Add type for value field in the return of the creation by TransactionBuilder methods.
- Fix known type errors.
- Bump axios from 1.6.8 to 1.7.4 and webpack from 5.78.0 to 5.94.0.
- Add TronWeb.address.toChecksumAddress and TronWeb.address.isChecksumAddress APIs.
- Fix the wrong action of `deocdeInput` API in Contract module. [#557](https://github.com/tronprotocol/tronweb/issues/557)

__6.0.0-beta.4__
- Replace `ethers@v5/abi` with abiCoder of `ethers@v6`.
- Bump ethers from v6.11.1 to v6.13.1.
- Export all Types and enum objects.
- Move `typescript` and other dev dependencies into `devDependencies` field in package.json.
- Change headers type in TronWeb constructor.

__6.0.0-beta.3__
- Support recovering transaction signer address by `trx.ecRecover`.
- Support both base58 format and hex format address field in keys of `updateAccountPermissions` params.
- Support type for contract instance.

__6.0.0-beta.2__
- Bump ethers from 6.8.0 to 6.11.1
- Bump ethereum-cryptography from 2.1.2 to 2.1.3
- Bump axios from 1.6.2 to 1.6.8

__6.0.0-beta.1__
- Support [TIP586](https://github.com/tronprotocol/tips/blob/master/tip-586.md) with `trx.getBandwidthPrices` and `trx.getEnergyPrices`.
- Support custom block header info when creating transaction.

__6.0.0-beta.0__
- Add full type definition for Typescript.
- Change Default exports to Named exports.
- Change `TronWeb.createRandom(options)` to `TronWeb.createRandom(password, path, wordlist)`.
- Change `TronWeb.fromMnemonic(mnemonic, path, wordlist)` to `TronWeb.fromMnemonic(mnemonic, path, password, wordlist)`.
- All methods in `Trx` and `TransactionBuilder` perform an strict check for type and position of parameters.
- All methods in TronWeb will throw an `Error` instance instead of a string. `e.message` should be used to access error information.
- Update `TronWeb#event` API with new backend service([#422](https://github.com/tronprotocol/tronweb/issues/422)).
- Remove `Contract#watch()` method.
- Support multi-dimension address array parameters in `TransactionBuilder#triggerSmartContract()`([#433](https://github.com/tronprotocol/tronweb/issues/433)).

__5.3.2__
- Add custom block header argument for building transactions locally in `transactionBuilder` lib
- Support [TIP586](https://github.com/tronprotocol/tips/blob/master/tip-586.md) by `trx.getBandwidthPrices` and `trx.getEnergyPrices`
- Support recover transaction signer address by `trx.ecRecover`
- Support multi-dimension address array such as `address[][]` for ABI params encoding  in `triggerSmartContract` and `createSmartContract`  [#433](https://github.com/tronprotocol/tronweb/issues/433)
- Fix error when `triggerSmartContract` with error address due to the undefined callback [#429](https://github.com/tronprotocol/tronweb/issues/429)
- Bump axios from 0.26.1 to 1.6.2 [#445](https://github.com/tronprotocol/tronweb/issues/445)

__5.3.1__
-   Fix `getBlockRange()` error for range of 1 ([#398](https://github.com/tronprotocol/tronweb/issues/398)).
-  Add support for `estimateenergy` in  `TransactionBuilder#deployConstantContract()` API.

__5.3.0__
- Replace `elliptic` with `ethereum-cryptography/secp256k1` 
- Bump ethers to ^6.6.0
- Optimize argument validation for `createToken`, `updateToken` and `applyForSR` 
- callValue can be 0 when the contract constructor is payable
- Support shouldPollResponse to customize poll times ([#368](https://github.com/tronprotocol/tronweb/issues/368))
- Support [Tip541](https://github.com/tronprotocol/tips/issues/541) by `transactionBuilder.cancelUnfreezeBalanceV2`
- Support [Tip542](https://github.com/tronprotocol/tips/issues/542) by adding a parameter in `transactionBuilder.delegateResource`
- Support estimate the energy used in contract deployment by `transactionBuilder.deployConstantContract`

__5.2.0__
- Support build transactions locally with protobuf 
- Support multi-sign for `setAccountId`, `updateBrokerage`, `clearABI`, `updateAccountPermissions` function in `transactionBuilder` lib

__5.1.0__
- Add `freezeBalanceV2`, `unfreezeBalanceV2`, `delegateResource`, `undelegateResource` and `withdrawExpireUnfreeze` function in transactiobBuiler lib to support stakeV2 
- Support `tronWeb.transactionBuilder.estimateEnergy` to estimate energy for triggersmartcontract transaction
- Add `getDelegatedResourceV2`, `getDelegatedResourceAccountIndexV2`, `getCanDelegatedMaxSize`, `getAvailableUnfreezeCount` and `getCanWithdrawUnfreezeAmount` function to query account resource info

__5.0.0__
- Add `tronWeb.utils.transaction` lib to serialize and deserialize transaction 
- Add `tronWeb.utils.transaction.txJsonToPb` function to convert transaction json to protobuf
- Add `tronWeb.utils.transaction.txPbToTxID` function to get txID from transaction protobuf
- Support new transaction builder `createAccount` 

__4.4.0__
- Support `createRandom` and `fromMnemonic` function
- Add `tronWeb.utils.message` lib, which includes `hashMessage`, `signMessage` and `verifyMessage`
- Add `signMessageV2` and `verifyMessageV2` in `tronWeb.trx` lib which can support plain text signature and verification
- Add `size` filter for event watch 

__4.3.0__
- Support `_signTypedData`

__4.2.0__
- Add the name key when the `call()` and `send()` methods has only one return value
- Optimize the `TriggerConstantContract()` method
- Update `axios` to version 0.26.1
- Update `karma` to version 6.3.17
- Update `puppeteer` to version 13.5.1

__4.1.0__
- Add `encodeParamsV2ByABI` and `decodeParamsV2ByABI` functions in `tronWeb.utils.abi` lib
- Support abi v2 for `triggerSmartContract`, `createSmartContract`, `call` and `send` methods
- Update `validator` to version 13.7.0
- Update `axios` to version 0.24.0
- Update discord group link

__4.0.1__
- Set _isConstant as true for call method
- Ignore max feeLimit check
- Change git repository url

__4.0.0__
- Support `broadcastHex` method
- Ignore fullnode version check when calling `createToken` method
- Update dependencies version
- Add strict mode for `pkToAddress` method

__3.2.7__
- Add options `rawParameter` that format of the parameters method and args when creating or triggering a contract
- Update `elliptic` to the latest version 6.5.4
- Update `validator` to the latest version 13.6.0

__3.2.6__
- Add setHeader function

__3.2.5__
- Set feeLimit max value as 5000 TRX

__3.2.4__
- Set feeLimit default value as 150 TRX

__3.2.3__
- Support triggerSmartContract function with empty character functionSelector and empty array parameters
- The triggerSmartContract function Support for anonymous contract parameter incoming

__3.2.2__
- Set feeLimit default value as 40 TRX
- The `createToken` method supports 0 in its precision

__3.1.0__
- Update `elliptic` to the latest version 6.5.3
- Update `ethers` to the latest version 5.0.8
- Fix `loadAbi()`

__3.0.0__
- Support sidechain for SunNetwork
- Set feeLimit default value as 20 TRX

__2.10.2__
- Support toHex function with a space and empty character as parameter
- The sign function supports visible as true.
- Fix delete the private key in test files
- Fix start method returned from watch is undefined #45

__2.10.1__
* Fix `trx.listExchangesPaginated`

__2.10.0__
* Fix `trx.getTokenListByName`

__2.9.0__
* Support smart contracts with function that requires an array of addresses as a parameter, included the constructor during the deployment

__2.8.1__
* Add options `keepTxID` to show also the txID when triggering a contract with `shouldPollResponse`

__2.8.0__
* Improve in the plugin architecture allows someone to implement a full lib at the same level of Trx and TransactionBuilder

__2.7.4__
* Fix bugs of trx.getBrokerage and trx.getReward function

__2.7.3__
* Support new apis related to Java-Tron 3.6.5
* Original withdrawBlockRewards method support to withdraw user's reward

__2.6.8__
* Support extension of transaction expiration
* Allow to add data to the transaction
* Many minor changes and fixes

__2.6.3__
* Support get unconfirmed transaction function

__2.6.0__
* Support trigger constant contract, clear abi and add account by id
* Add permission id option in functions related to creating transaction
* Support multi-sign without permission id

__2.5.6__
* Reverse PR #6

__2.5.5__
* Ignore `receiverAddress` during `freezeBalance` and `unfreezeBalance` if it is equal to the owner address

__2.5.4__
* Adds cache in Trx to cache Contracts locally and make the process more efficient

__2.5.2__
* Adds static methods `Trx.signString` and `Trx.verifySignature`

__2.5.0__
* Allows freeBandwidth, freeBandwidthLimit, frozenAmount and frozenDuration to be zero

__2.3.7__
* Get rid of jssha to reduce the size of the package a little bit.

__2.3.6__
* Supports `/wallet/getapprovedlist` and `/wallet/getsignweight` JavaTron API.
* Adds test for multi-sign workflow.

__2.3.5__
* Fixes a typo in `#event.getEventsByContractAddress` naming.

__2.3.4__
* Adds options to `#plugin.register` to pass parameters to `pluginInterface`.

__2.3.3__
* Adds filters during event watching.

__2.3.2__
* Removes mixed approach instantiating tronWeb. Before you could pass the servers as an object, and the privateKey as a separate parameter. Now, you pass them either in the options object or in the params.

__2.3.1__
* Adds support for not-tld domain, like http://localhost
* Improve the new format, allow passing the privateKey as a property in the option object

__2.3.0__
* Introduces new format to instantiate tronWeb, passing an options object instead that `fullNode`, `solidityNode` and `eventServer` as separate params
* Fixes bug in `_watch` which causes a continuous update of the `since` parameter
