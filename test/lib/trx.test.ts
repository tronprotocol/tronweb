/* eslint-disable @typescript-eslint/ban-ts-comment */
import { assert, vi } from 'vitest';
import assertThrow from '../helpers/assertThrow.js';
import wait from '../helpers/wait.js';
import broadcaster from '../helpers/broadcaster.js';
import tronWebBuilder from '../helpers/tronWebBuilder.js';
import { TronWeb, Trx } from '../setup/TronWeb.js';
import waitChainData from '../helpers/waitChainData.js';
import signMessageTests from '../testcases/src/sign-message.js';
import config from '../helpers/config.js';
import { Address, Exchange, Proposal, Token } from '../../src/types/Trx.js';
import { CreateSmartContractTransaction, SignedTransaction, Transaction } from '../../src/types/Transaction.js';
import { txJsonToPb, txPbToTxID, txPbToRawDataHex } from '../../src/utils/transaction.js';
import { deepCopyJson } from '../../src/lib/TransactionBuilder/helper.js';
import { Permission } from '../../src/types/Contract.js';
import contracts from '../fixtures/contracts.js';
import { createEmptyBlock } from '../helpers/createEmptyBlock.js';
const tests = signMessageTests.tests;
const testRevertContract = contracts.testRevert;
const { ADDRESS_BASE58, PRIVATE_KEY, getTokenOptions, FULL_NODE_API } = config;

const FAKE_TXID = 'f'.repeat(64);

// A shallow copy of `transaction` whose `txID` is an accessor answering the real txID on the
// first `realReads` reads and FAKE_TXID on every later one.
function withSwappingTxID<T extends Transaction>(transaction: T, realReads = 1): T {
    let reads = 0;
    const trapped = { ...transaction };
    Object.defineProperty(trapped, 'txID', {
        enumerable: true,
        configurable: true,
        get: () => (reads++ < realReads ? transaction.txID : FAKE_TXID),
    });
    return trapped;
}

describe('TronWeb.trx', function () {
    let accounts: {
        hex: Address[];
        b58: Address[];
        pks: string[];
    };
    let tronWeb: TronWeb;

    beforeAll(async function () {
        tronWeb = tronWebBuilder.createInstance();
        // ALERT this works only with Tron Quickstart:
        accounts = await tronWebBuilder.getTestAccounts(-1);
    });

    // Contrstuctor Test
    describe.concurrent('#constructor()', function () {
        it('should have been set a full instance in tronWeb', function () {
            assert.instanceOf(tronWeb.trx, Trx);
        });
    });

    // Account Test — the nested suites broadcast only from distinct accounts (or
    // with distinct contract types), and every test body is a read, so the whole
    // group runs concurrently.
    describe.concurrent('#Account Test', function () {
        describe('#getAccount', async function () {
            const idx = 10;

            it('should get account by hex or base58 address', async function () {
                const addressType = ['hex', 'b58'];
                let account;
                for (const type of addressType) {
                    account = await tronWeb.trx.getAccount(accounts[type as keyof typeof accounts][idx]);
                    assert.equal(account.address, accounts.hex[idx]);
                }
            });

            it('should throw address is not valid error', async function () {
                await assertThrow(tronWeb.trx.getAccount('notAnAddress'), 'Invalid address provided');
            });
        });

        describe('#getAccountById', async function () {
            const idx = 11;
            let accountId: string;

            beforeAll(async function () {
                accountId = TronWeb.toHex(`testtest${Math.ceil(Math.random() * 100)}`);
                const transaction = await tronWeb.transactionBuilder.setAccountId(accountId, accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);
            });

            it('should get confirmed account by id', async function () {

                while (true) {
                    const account = await tronWeb.trx.getAccountById(accountId);
                    if (Object.keys(account).length === 0) {
                        await wait(3);
                        continue;
                    } else {
                        assert.equal(account.account_id, accountId.slice(2));
                        break;
                    }
                }
            });

            it('should throw accountId is not valid error', async function () {
                const ids = ['', '12', '616161616262626231313131313131313131313131313131313131313131313131313131313131'];
                for (const id of ids) {
                    await assertThrow(tronWeb.trx.getAccountById(id), 'Invalid accountId provided');
                }
            });
        });

        describe('#getAccountResources', async function () {
            const idx = 10;

            it('should get account resource by hex or base58 address', async function () {
                const addressType = ['hex', 'b58'];
                let accountResource;
                for (const type of addressType) {
                    accountResource = await tronWeb.trx.getAccountResources(accounts[type as keyof typeof accounts][idx]);
                    assert.isDefined(accountResource.freeNetLimit);
                    assert.isDefined(accountResource.TotalEnergyLimit);
                }
            });

            it('should throw address is not valid error', async function () {
                await assertThrow(tronWeb.trx.getAccountResources('notAnAddress'), 'Invalid address provided');
            });
        });

        describe('#getDelegatedResourceV2', async function () {
            const idx = 10;

            beforeAll(async function () {
                const transaction2 = await tronWeb.transactionBuilder.freezeBalanceV2(100e6, 'BANDWIDTH', accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction2);
                const transaction = await tronWeb.transactionBuilder.delegateResource(
                    10e6,
                    accounts.hex[idx + 1],
                    'BANDWIDTH',
                    accounts.hex[idx]
                );
                await broadcaster(null, accounts.pks[idx], transaction);
                await wait(10);
            });

            it('should get the resource delegation information', async function () {
                const addressType = ['hex', 'b58'];
                let delegationInfo;
                for (const type of addressType) {
                    delegationInfo = await tronWeb.trx.getDelegatedResourceV2(
                        accounts[type as keyof typeof accounts][idx],
                        accounts[type as keyof typeof accounts][idx + 1]
                    );
                    assert.isDefined(delegationInfo.delegatedResource);
                }
            });

            it('should get the resource delegation information when confirmed is true', async function () {
                const delegationInfo = await tronWeb.trx.getDelegatedResourceV2(accounts['hex'][idx], accounts['hex'][idx + 1], {
                    confirmed: true,
                });
                assert.isDefined(delegationInfo.delegatedResource);
            });

            it('should get the resource delegation information when confirmed is false', async function () {
                const delegationInfo = await tronWeb.trx.getDelegatedResourceV2(accounts['hex'][idx], accounts['hex'][idx + 1], {
                    confirmed: false,
                });
                assert.isDefined(delegationInfo.delegatedResource);
            });

            it('should not throw error when fromAddress and toAddress are omitted', async function () {
                await tronWeb.trx.getDelegatedResourceV2();
            });

            it('should not throw error when toAddress is omitted', async function () {
                await tronWeb.trx.getDelegatedResourceV2(accounts['hex'][idx]);
            });

            it('should not throw error when options is omitted', async function () {
                await tronWeb.trx.getDelegatedResourceV2(accounts['hex'][idx], accounts['hex'][idx + 1]);
            });

            it('should throw origin address is not valid error', async function () {
                await assertThrow(tronWeb.trx.getDelegatedResourceV2('notAnAddress'), 'Invalid address provided');
            });

            it('should throw receiver address is not valid error', async function () {
                await assertThrow(
                    tronWeb.trx.getDelegatedResourceV2(accounts.hex[idx], 'notAnAddress'),
                    'Invalid address provided'
                );
            });
        });

        describe('#getDelegatedResourceAccountIndexV2', async function () {
            const idx = 10;

            beforeAll(async function () {
                const transaction2 = await tronWeb.transactionBuilder.freezeBalanceV2(100e6, 'BANDWIDTH');
                await broadcaster(null, PRIVATE_KEY, transaction2);
                const transaction = await tronWeb.transactionBuilder.delegateResource(
                    10e6,
                    accounts.hex[idx],
                    'BANDWIDTH',
                    tronWeb.defaultAddress.hex as string
                );
                await broadcaster(null, PRIVATE_KEY, transaction);
                await wait(10); // wait for solidity
            });

            it('should get the resource delegation account information', async function () {
                const addressType = ['hex', 'b58'];
                let delegationInfo;
                for (const type of addressType) {
                    delegationInfo = await tronWeb.trx.getDelegatedResourceAccountIndexV2(
                        accounts[type as keyof typeof accounts][idx]
                    );
                    assert.isDefined(delegationInfo.account);
                    assert.isArray(delegationInfo.toAccounts);
                }
            });

            it('should get the resource delegation account information when options is omitted', async function () {
                const delegationInfo = await tronWeb.trx.getDelegatedResourceAccountIndexV2(accounts.hex[idx]);
                assert.isDefined(delegationInfo.account);
                assert.isArray(delegationInfo.toAccounts);
            });

            it('should get the resource delegation account information when confirmed is true', async function () {
                const delegationInfo = await tronWeb.trx.getDelegatedResourceAccountIndexV2(accounts['hex'][idx], {
                    confirmed: true,
                });
                assert.isDefined(delegationInfo.account);
                assert.isArray(delegationInfo.toAccounts);
            });

            it('should get the resource delegation account information when confirmed is false', async function () {
                const delegationInfo = await tronWeb.trx.getDelegatedResourceAccountIndexV2(accounts['hex'][idx], {
                    confirmed: false,
                });
                assert.isDefined(delegationInfo.account);
                assert.isArray(delegationInfo.toAccounts);
            });

            it('should get the resource delegation account information when origin address is omitted', async function () {
                const delegationInfo = await tronWeb.trx.getDelegatedResourceAccountIndexV2();
                assert.isDefined(delegationInfo.account);
                assert.isArray(delegationInfo.toAccounts);
            });

            it('should throw address is not valid error', async function () {
                await assertThrow(tronWeb.trx.getDelegatedResourceAccountIndexV2('notAnAddress'), 'Invalid address provided');
            });
        });

        describe('#getCanDelegatedMaxSize', async function () {
            const idx = 10;

            beforeAll(async function () {
                const transaction2 = await tronWeb.transactionBuilder.freezeBalanceV2(10e6, 'ENERGY', accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction2);
                await wait(60); // wait for solidity
            });

            it('should get the max resource can delegate', async function () {
                const addressType = ['hex', 'b58'];
                for (const type of addressType) {
                    const { max_size } = await tronWeb.trx.getCanDelegatedMaxSize(
                        accounts[type as keyof typeof accounts][idx],
                        'ENERGY'
                    );
                    assert.isNumber(max_size);
                }
            });

            it('should get the max resource can delegate when options is omitted', async function () {
                const { max_size } = await tronWeb.trx.getCanDelegatedMaxSize(accounts.hex[idx], 'ENERGY');
                assert.isNumber(max_size);
            });

            it('should get the max resource can delegate when confirmed is true', async function () {
                const { max_size } = await tronWeb.trx.getCanDelegatedMaxSize(accounts['hex'][idx], 'ENERGY', {
                    confirmed: true,
                });
                assert.isNumber(max_size);
            });

            it('should get the max resource can delegate when confirmed is false', async function () {
                const { max_size } = await tronWeb.trx.getCanDelegatedMaxSize(accounts['hex'][idx], 'ENERGY', {
                    confirmed: false,
                });
                assert.isNumber(max_size);
            });

            it('should get the max resource can delegate when resource type is omitted', async function () {
                const { max_size } = await tronWeb.trx.getCanDelegatedMaxSize(accounts['hex'][idx]);
                assert.isNumber(max_size);
            });

            it('should get the max resource can delegate when address and resource type are omitted', async function () {
                const { max_size } = await tronWeb.trx.getCanDelegatedMaxSize();
                assert.isNumber(max_size);
            });

            it('should throw address is not valid error', async function () {
                await assertThrow(tronWeb.trx.getCanDelegatedMaxSize('notAnAddress'), 'Invalid address provided');
            });

            it('should throw resource type is not valid error', async function () {
                await assertThrow(
                    // @ts-ignore
                    tronWeb.trx.getCanDelegatedMaxSize(accounts.hex[idx], 'abc'),
                    'Invalid resource provided: Expected "BANDWIDTH" or "ENERGY"'
                );
            });
        });

        describe('#getAvailableUnfreezeCount', async function () {
            const idx = 10;

            it('should get the times user can do UnFreezeBalanceV2', async function () {
                const addressType = ['hex', 'b58'];
                for (const type of addressType) {
                    const { count } = await tronWeb.trx.getAvailableUnfreezeCount(accounts[type as keyof typeof accounts][idx]);
                    assert.isNumber(count);
                }
            });

            it('should get the times user can do UnFreezeBalanceV2 when options is omitted', async function () {
                const { count } = await tronWeb.trx.getAvailableUnfreezeCount(accounts.hex[idx]);
                assert.isNumber(count);
            });

            it('should get the times user can do UnFreezeBalanceV2 when confirmed is true', async function () {
                const { count } = await tronWeb.trx.getAvailableUnfreezeCount(accounts['hex'][idx], { confirmed: true });
                assert.isNumber(count);
            });

            it('should get the times user can do UnFreezeBalanceV2 when confirmed is false', async function () {
                const { count } = await tronWeb.trx.getAvailableUnfreezeCount(accounts['hex'][idx], { confirmed: false });
                assert.isNumber(count);
            });

            it('should get the times user can do UnFreezeBalanceV2 when address is omitted', async function () {
                const { count } = await tronWeb.trx.getAvailableUnfreezeCount();
                assert.isNumber(count);
            });

            it('should throw address is not valid error', async function () {
                await assertThrow(tronWeb.trx.getAvailableUnfreezeCount('notAnAddress'), 'Invalid address provided');
            });
        });

        describe('#getCanWithdrawUnfreezeAmount', async function () {
            const idx = 11;

            beforeAll(async function () {
                const transaction2 = await tronWeb.transactionBuilder.freezeBalanceV2(100e6, 'ENERGY', accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction2);
                const transaction = await tronWeb.transactionBuilder.unfreezeBalanceV2(10e6, 'ENERGY', accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);

                const transaction3 = await tronWeb.transactionBuilder.freezeBalanceV2(100e6, 'ENERGY');
                await broadcaster(null, PRIVATE_KEY, transaction3);
                const transaction4 = await tronWeb.transactionBuilder.unfreezeBalanceV2(
                    10e6,
                    'ENERGY',
                    tronWeb.defaultAddress.hex as Address
                );
                await broadcaster(null, PRIVATE_KEY, transaction4);
                await wait(65);
            });

            it('should get the amount of a widrawUnfreeze operation', async function () {
                const addressType = ['hex', 'b58'];
                for (const type of addressType) {
                    const { amount } = await tronWeb.trx.getCanWithdrawUnfreezeAmount(
                        accounts[type as keyof typeof accounts][idx],
                        Date.now()
                    );
                    assert.isNumber(amount);
                }
            });

            it('should get the amount of a widrawUnfreeze operation when options is omitted', async function () {
                const { amount } = await tronWeb.trx.getCanWithdrawUnfreezeAmount(accounts.hex[idx], Date.now());
                assert.isNumber(amount);
            });

            it('should get the amount of a widrawUnfreeze operation when confirmed is true', async function () {
                const { amount } = await tronWeb.trx.getCanWithdrawUnfreezeAmount(accounts['hex'][idx], Date.now(), {
                    confirmed: true,
                });
                assert.isNumber(amount);
            });

            it('should get the amount of a widrawUnfreeze operation when confirmed is false', async function () {
                const { amount } = await tronWeb.trx.getCanWithdrawUnfreezeAmount(accounts['hex'][idx], Date.now(), {
                    confirmed: false,
                });
                assert.isNumber(amount);
            });

            it('should get the amount of a widrawUnfreeze operation when address and timestamp are omitted', async function () {
                const { amount } = await tronWeb.trx.getCanWithdrawUnfreezeAmount();
                assert.isNumber(amount);
            });

            it('should throw address is not valid error', async function () {
                await assertThrow(
                    tronWeb.trx.getCanWithdrawUnfreezeAmount('notAnAddress', Date.now()),
                    'Invalid address provided'
                );
            });

            it('should throw timestamp is not valid error', async function () {
                await assertThrow(tronWeb.trx.getCanWithdrawUnfreezeAmount(accounts.hex[idx], -1), 'Invalid timestamp provided');
            });
        });

        describe('#getBalance', async function () {
            const idx = 10;

            it('should get balance by hex or base58 address', async function () {
                const addressType = ['hex', 'b58'];
                let balance;
                for (const type of addressType) {
                    balance = await tronWeb.trx.getBalance(accounts[type as keyof typeof accounts][idx]);
                    assert.isTrue(balance >= 0);
                }
            });
        });

        describe('#getBandwidth', async function () {
            const idx = 10;

            it('should get bandwith by hex or base58 address', async function () {
                const addressType = ['hex', 'b58'];
                let bp;
                for (const type of addressType) {
                    bp = await tronWeb.trx.getBandwidth(accounts[type as keyof typeof accounts][idx]);
                    assert.isTrue(bp >= 0);
                }
            });
        });

        describe('#getUnconfirmedAccount', async function () {
            const idx = 11;
            let toHex: Address;

            beforeAll(async function () {

                const account = await tronWeb.createAccount();
                toHex = account.address.hex;
                const transaction = await tronWeb.transactionBuilder.sendTrx(account.address.hex, 10e5, accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);
                await waitChainData('account', account.address.hex);
            });

            it('should get unconfirmed account by address', async function () {
                const account = await tronWeb.trx.getUnconfirmedAccount(toHex);
                assert.equal(account.address, toHex.toLowerCase());
            });

            it('should throw address is not valid error', async function () {
                await assertThrow(tronWeb.trx.getUnconfirmedAccount('notAnAddress'), 'Invalid address provided');
            });
        });

        describe('#geUnconfirmedAccountById', async function () {
            const idx = 10;

            let accountId: string;

            beforeAll(async function () {
                accountId = TronWeb.toHex(`testtest${Math.ceil(Math.random() * 100)}`);
                const transaction = await tronWeb.transactionBuilder.setAccountId(accountId, accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);
                await waitChainData('accountById', accountId);
            });

            it('should get unconfirmed account by id', async function () {
                const account = await tronWeb.trx.getUnconfirmedAccountById(accountId);
                assert.equal(account.account_id, accountId.slice(2));
            });

            it('should throw accountId is not valid error', async function () {
                const ids = ['', '12', '616161616262626231313131313131313131313131313131313131313131313131313131313131'];
                for (const id of ids) {
                    await assertThrow(tronWeb.trx.getUnconfirmedAccountById(id), 'Invalid accountId provided');
                }
            });
        });

        describe('#getUnconfirmedBalance', async function () {
            const idx = 12;
            let toHex: Address;

            beforeAll(async function () {

                const account = await tronWeb.createAccount();
                toHex = account.address.hex;
                const transaction = await tronWeb.transactionBuilder.sendTrx(account.address.hex, 10e5, accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);
                await waitChainData('account', account.address.hex);
            });

            it('should get unconfirmed balance by account address', async function () {
                const balance = await tronWeb.trx.getUnconfirmedBalance(toHex);
                assert.equal(balance, 10e5);
            });
        });

        describe('#updateAccount', async function () {
            const idx = 13;

            it('should update account name', async function () {
                const accountName = Math.random().toString(36).substr(2);
                await tronWeb.trx.updateAccount(accountName, { privateKey: accounts.pks[idx], address: accounts.hex[idx] });
                const account = await tronWeb.trx.getUnconfirmedAccount(accounts.hex[idx]);
                assert.equal(tronWeb.toUtf8(account.account_name), accountName);
            });

            it('should throw name must be a string error', async function () {
                await assertThrow(tronWeb.trx.updateAccount(''), 'Name must be a string');
            });
        });
    });

    // Signature Test
    describe('#Sign Test', function () {
        describe('#sign', async function () {
            const idx = 14;
            let transaction: Transaction;

            beforeEach(async function () {
                transaction = await tronWeb.transactionBuilder.freezeBalance(10e5, 3, 'BANDWIDTH', accounts.b58[idx]);
            });

            it('should sign a transaction', async function () {
                const signedTransaction = await tronWeb.trx.sign(transaction, accounts.pks[idx]);
                assert.equal(signedTransaction.txID, transaction.txID);
                assert.equal(signedTransaction.signature.length, 1);
            });

            it('should throw transaction is already signed error', async function () {
                const signedTransaction = await tronWeb.trx.sign(transaction, accounts.pks[idx]);
                await assertThrow(tronWeb.trx.sign(signedTransaction, accounts.pks[idx]), 'Transaction is already signed');
            });

            it('should throw private key does not match address error', async function () {
                await assertThrow(
                    tronWeb.trx.sign(transaction, accounts.pks[idx + 1]),
                    'Private key does not match address in transaction'
                );
            });

            it('should throw Invalid transaction', async function () {
                transaction.raw_data_hex += '00';
                await assertThrow(tronWeb.trx.sign(transaction, accounts.pks[idx]), 'Invalid transaction');
            });
        });

        describe('#sign (message) / #signMessageV2 / #signTypedData private key handling', function () {
            const key = 'e5a7d3c6b1f04c2d9e8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e';
            const domain = { name: 'Key Test', version: '1', chainId: 1 };
            const types = { Mail: [{ name: 'contents', type: 'string' }] };
            const value = { contents: 'Hello, Bob!' };

            const sinks: Record<string, (pk: string) => unknown> = {
                'trx.sign(hexMessage, pk)': (pk) => tronWeb.trx.sign('0xdeadbeef', pk),
                'trx.sign(hexMessage, pk, false)': (pk) => tronWeb.trx.sign('0xdeadbeef', pk, false),
                'trx.signMessageV2': (pk) => tronWeb.trx.signMessageV2('hello', pk),
                'trx.signTypedData': (pk) => tronWeb.trx.signTypedData(domain, types, value, pk),
                'trx._signTypedData': (pk) => tronWeb.trx._signTypedData(domain, types, value, pk),
                'Trx.signString': (pk) => Trx.signString('deadbeef', pk),
            };

            for (const [name, sink] of Object.entries(sinks)) {
                it(`${name} accepts the key with or without 0x and in either hex case`, async function () {
                    const reference = await sink(key);
                    assert.equal(await sink('0x' + key), reference);
                    assert.equal(await sink(key.toUpperCase()), reference);
                });

                for (const [variant, pk] of Object.entries({
                    'trailing newline': key + '\n',
                    '63 hex digits': key.slice(1),
                    '0X prefix': '0X' + key,
                })) {
                    it(`${name} rejects a key with a ${variant} without echoing it`, async function () {
                        let error: any;
                        try {
                            await sink(pk);
                        } catch (err) {
                            error = err;
                        }
                        assert.instanceOf(error, Error);
                        assert.equal(error.message, 'Invalid private key provided');
                        assert.isUndefined((error as any).value);
                        assert.notInclude(error.message, key.slice(1));
                    });
                }
            }

            it('rejects a missing default private key with the same error', async function () {
                const noKey = tronWebBuilder.createInstance();
                noKey.defaultPrivateKey = false;
                await assertThrow(noKey.trx.sign('0xdeadbeef'), 'Invalid private key provided');
                assert.throws(() => noKey.trx.signMessageV2('hello'), 'Invalid private key provided');
                assert.throws(() => noKey.trx.signTypedData(domain, types, value), 'Invalid private key provided');
            });
        });

        describe('#sign / #multiSign (transaction snapshot)', function () {
            const idx = 14;

            it('sign should sign the txID it validated, not what a getter returns afterwards', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[idx]);
                const signed = await tronWeb.trx.sign(withSwappingTxID(transaction), accounts.pks[idx]);

                assert.equal(signed.txID, transaction.txID);
                assert.equal(tronWeb.trx.ecRecover(signed), accounts.b58[idx]);
            });

            it("sign should not mutate the caller's transaction", async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[idx]);
                const signed = await tronWeb.trx.sign(transaction, accounts.pks[idx]);

                assert.notStrictEqual(signed, transaction);
                assert.equal(signed.signature.length, 1);
                assert.isUndefined((transaction as Partial<SignedTransaction>).signature);
            });

            it('sign should reject a transaction that cannot be snapshotted', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[idx]);
                const circular: Transaction & { self?: unknown } = { ...transaction };
                circular.self = circular;

                await assertThrow(tronWeb.trx.sign(circular, accounts.pks[idx]), undefined, 'Invalid transaction provided');
            });

            it('multiSign should sign the txID it validated, not what a getter returns afterwards', async function () {
                // A Permission_id already inside the tx keeps multiSign off the getSignWeight path.
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[idx], {
                    permissionId: 2,
                });
                const signed = await tronWeb.trx.multiSign(withSwappingTxID(transaction), accounts.pks[idx]);

                assert.equal(signed.txID, transaction.txID);
                assert.equal(tronWeb.trx.ecRecover(signed), accounts.b58[idx]);
            });

            it("multiSign should not write Permission_id or signatures into the caller's transaction", async function () {
                const signerPk = accounts.pks[idx];
                const signerAddress = tronWeb.address.toHex(tronWeb.address.fromPrivateKey(signerPk) as string).toLowerCase();
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[idx]);

                // What the node hands back: the same tx with Permission_id = 2 and recomputed txID / raw_data_hex.
                const refreshed = deepCopyJson<Transaction>(transaction);
                refreshed.raw_data.contract[0].Permission_id = 2;
                const pb = txJsonToPb(refreshed);
                refreshed.txID = txPbToTxID(pb).replace(/^0x/, '');
                refreshed.raw_data_hex = txPbToRawDataHex(pb).toLowerCase();

                const spy = vi.spyOn(tronWeb.trx, 'getSignWeight').mockResolvedValue({
                    result: { code: 'NOT_ENOUGH_PERMISSION', message: '' },
                    permission: { keys: [{ address: signerAddress, weight: 1 }] },
                    approved_list: [],
                    current_weight: 0,
                    transaction: { transaction: refreshed },
                } as any);

                try {
                    const signed = await tronWeb.trx.multiSign(transaction, signerPk, 2);

                    assert.equal(signed.raw_data.contract[0].Permission_id, 2);
                    assert.equal(signed.signature.length, 1);
                    // getSignWeight must have been fed the snapshot, and the caller's object left untouched.
                    assert.notStrictEqual(spy.mock.calls[0][0], transaction);
                    assert.isUndefined(transaction.raw_data.contract[0].Permission_id);
                    assert.isUndefined((transaction as Partial<SignedTransaction>).signature);
                } finally {
                    spy.mockRestore();
                }
            });
        });

        describe('#ecRecover', async function () {
            const idx = 14;
            let transaction: SignedTransaction;

            beforeAll(async function () {
                const tx = await tronWeb.transactionBuilder.sendTrx(accounts.b58[idx - 1], 10, accounts.b58[idx]);
                transaction = await tronWeb.trx.sign(tx, accounts.pks[idx]);
            });

            it('should verify signature of signed transaction', async function () {
                const recoveredAddress = tronWeb.trx.ecRecover(transaction);
                assert.equal(recoveredAddress, accounts.b58[idx]);
            });

            it('should verify signatures of signed transaction', async function () {
                transaction = await tronWeb.trx.multiSign(transaction, accounts.pks[idx + 1]);
                const recoveredAddresses = tronWeb.trx.ecRecover(transaction);
                for (let i = 0; i < recoveredAddresses.length; i++) {
                    assert.equal(recoveredAddresses[i], accounts.b58[idx+i]);
                }
            });

            it('should read txID once and recover every signature against it, not re-read it per signature', async function () {
                const tx = await tronWeb.transactionBuilder.sendTrx(accounts.b58[idx - 1], 10, accounts.b58[idx]);
                const signed = await tronWeb.trx.multiSign(await tronWeb.trx.sign(tx, accounts.pks[idx]), accounts.pks[idx + 1]);

                // The snapshot reads txID exactly once; validation and every recovery use that value.
                const recovered = tronWeb.trx.ecRecover(withSwappingTxID(signed));
                assert.deepEqual(recovered, [accounts.b58[idx], accounts.b58[idx + 1]]);
            });

            it('should throw Invalid transaction error', async function () {
                const tx = JSON.parse(JSON.stringify(transaction));
                tx.txID += 't';
                try {
                    tronWeb.trx.ecRecover(tx);
                } catch (e: any) {
                    assert.equal(e.message, 'Invalid transaction');
                }
            });

            it('should throw Transaction is not signed error', async function () {
                const tx = JSON.parse(JSON.stringify(transaction));
                delete tx.signature;
                try {
                    tronWeb.trx.ecRecover(tx);
                } catch (e: any) {
                    assert.equal(e.message, 'Transaction is not signed');
                }
            });
        });

        describe.concurrent('#signMessage', async function () {
            const idx = 14;

            it('should sign a hex string message', async function () {
                const hexMsg = '0xe66f4c8f323229131006ad3e4a2ca65dfdf339f0';
                const signedMsg = await tronWeb.trx.sign(hexMsg, accounts.pks[idx]);
                assert.isTrue(signedMsg.startsWith('0x'));
            });

            it('should throw expected hex message input error', async function () {
                const hexMsg = 'xxe66f4c8f323229131006ad3e4a2ca65dfdf339f0';
                await assertThrow(
                    tronWeb.trx.sign(hexMsg, accounts.pks[idx]),
                    'Expected hex message input'
                );
            });
        });

        describe.concurrent('#verifyMessage', async function () {
            const idx = 14;
            let hexMsg: string;
            let signedMsg: string;

            beforeAll(async function () {
                hexMsg = '0xe66f4c8f323229131006ad3e4a2ca65dfdf339f0';
                signedMsg = await tronWeb.trx.sign(hexMsg, accounts.pks[idx], undefined, false);
            });

            it('should verify signature of signed string message', async function () {
                const result = await tronWeb.trx.verifyMessage(hexMsg, signedMsg, accounts.hex[idx], undefined);
                assert.isTrue(result);
            });

            it('should throw expected hex message input error', async function () {
                await assertThrow(
                    tronWeb.trx.verifyMessage(
                        'xxe66f4c8f323229131006ad3e4a2ca65dfdf339f0',
                        signedMsg,
                        accounts.hex[idx],
                        undefined
                    ),
                    'Expected hex message input'
                );
            });

            it('should throw signature does not match error', async function () {
                const fakeSig =
                    '0xafd220c015fd38ffcd34455ddf4f11d20549d9565f558dd84b508c37854727887879d62e675a285c0caf' +
                    'a34ea7814b0ae5b74835bdfb612205deb8b97d7c24811c';
                await assertThrow(
                    tronWeb.trx.verifyMessage(hexMsg, fakeSig, accounts.hex[idx], undefined),
                    'Signature does not match'
                );
            });
        });

        describe.concurrent('#signTypedData', async function () {
            // All properties on a domain are optional
            const domain = {
                name: 'TrcToken Test',
                version: '1',
                chainId: '0xd698d4192c56cb6be724a558448e2684802de4d6cd8690dc',
                verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC',
            };

            // The named list of all type definitions
            const types = {
                FromPerson: [
                    { name: 'name', type: 'string' },
                    { name: 'wallet', type: 'address' },
                    { name: 'trcTokenId', type: 'trcToken' },
                ],
                ToPerson: [
                    { name: 'name', type: 'string' },
                    { name: 'wallet', type: 'address' },
                    { name: 'trcTokenArr', type: 'trcToken[]' },
                ],
                Mail: [
                    { name: 'from', type: 'FromPerson' },
                    { name: 'to', type: 'ToPerson' },
                    { name: 'contents', type: 'string' },
                    { name: 'tAddr', type: 'address[]' },
                    { name: 'trcTokenId', type: 'trcToken' },
                    { name: 'trcTokenArr', type: 'trcToken[]' },
                ],
            };

            // The data to sign
            const value = {
                from: {
                    name: 'Cow',
                    wallet: '0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826',
                    trcTokenId: '1002000',
                },
                to: {
                    name: 'Bob',
                    wallet: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB',
                    trcTokenArr: ['1002000', '1002000'],
                },
                contents: 'Hello, Bob!',
                tAddr: ['0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB', '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB'],
                trcTokenId: '1002000',
                trcTokenArr: ['1002000', '1002000'],
            };

            it('should sign typed data', async function () {
                const signature = tronWeb.trx.signTypedData(domain, types, value);
                const result = tronWeb.trx.verifyTypedData(domain, types, value, signature);

                // assert.equal(signature, '0xb98a61f301a383be6b078fa602ebdd76294302e6bab51cd4bcb3e4f241e7cae662ac21b2e95d8db637fa5db9dd38f2e7d1236e8f2ed3ee1d0e80bac641578f191c');
                assert.isTrue(result);

                const signature2 = tronWeb.trx.signTypedData(domain, types, value);
                const result2 = tronWeb.trx.verifyTypedData(domain, types, value, signature);
                assert.isTrue(signature2.startsWith('0x'));
                assert.isTrue(result2);
            });

            it('should sign typed data with private key', function () {
                const idx = 14;

                const signature = Trx.signTypedData(domain, types, value, accounts.pks[idx]);

                const tDomain = {
                    ...domain,
                    verifyingContract: 'TUe6BwpA7sVTDKaJQoia7FWZpC9sK8WM2t',
                };
                const tValue = {
                    ...value,
                    from: {
                        ...value.from,
                        wallet: 'TUg28KYvCXWW81EqMUeZvCZmZw2BChk1HQ',
                    },
                    to: {
                        ...value.to,
                        wallet: 'TT5rFsXYCrnzdE2q1WdR9F2SuVY59A4hoM',
                    },
                    tAddr: ['TT5rFsXYCrnzdE2q1WdR9F2SuVY59A4hoM', 'TT5rFsXYCrnzdE2q1WdR9F2SuVY59A4hoM'],
                };
                const tSignature = Trx.signTypedData(tDomain, types, tValue, accounts.pks[idx]);

                const result = Trx.verifyTypedData(domain, types, value, signature, accounts.b58[idx]);

                assert.isTrue(signature.startsWith('0x'));
                assert.equal(tSignature, signature);
                assert.isTrue(result);
            });

            it('signs a snapshot of the domain when a getter changes its answer between reads', function () {
                const idx = 14;
                let reads = 0;
                const trapped = { ...domain };
                // Answers the real chainId on the first read and a different one on every later read.
                Object.defineProperty(trapped, 'chainId', {
                    enumerable: true,
                    configurable: true,
                    get: () => (reads++ === 0 ? domain.chainId : 999),
                });

                const signature = Trx.signTypedData(trapped, types, value, accounts.pks[idx]);

                assert.equal(signature, Trx.signTypedData(domain, types, value, accounts.pks[idx]));
                assert.isTrue(Trx.verifyTypedData(domain, types, value, signature, accounts.b58[idx]));
            });

            it('should throw signature does not match error', function () {
                const idx = 14;

                try {
                    const signature = Trx.signTypedData(domain, types, value, accounts.pks[idx - 1]);
                    tronWeb.trx.verifyTypedData(domain, types, value, signature, accounts.b58[idx]);
                } catch (error: any) {
                    assert.equal(error.message, 'Signature does not match');
                }
            });
        });

        describe('#multiSignTransaction', async function () {
            const ownerIdx = 15;
            const idxS = 15;
            const idxE = 18;
            const threshold = 3;

            beforeAll(async function () {
                // update account permission
                const ownerAddress = accounts.hex[ownerIdx];
                const ownerPk = accounts.pks[ownerIdx];
                const ownerPermission: Permission = {
                    type: 0,
                    permission_name: 'owner',
                    threshold,
                    keys: [],
                };
                const activePermission: Permission = {
                    type: 2,
                    permission_name: 'active0',
                    threshold,
                    operations: '7fff1fc0033ec107000000000000000000000000000000000000000000000000',
                    keys: [],
                };

                for (let i = idxS; i < idxE; i++) {
                    const address = accounts.hex[i];
                    const weight = 1;
                    ownerPermission.keys.push({ address: address, weight: weight });
                    activePermission.keys.push({ address: address, weight: weight });
                }

                const updateTransaction = await tronWeb.transactionBuilder.updateAccountPermissions(
                    ownerAddress,
                    ownerPermission,
                    undefined,
                    [activePermission]
                );
                assert.isTrue(updateTransaction.txID && updateTransaction.txID.length === 64);

                // broadcast update transaction
                const signedUpdateTransaction = await tronWeb.trx.sign(updateTransaction, ownerPk, undefined, false);
                await tronWeb.trx.broadcast(signedUpdateTransaction);

                await wait(3);
            });

            it('should multi-sign a transaction by owner permission', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);
                let signedTransaction = transaction as SignedTransaction;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i], 0);
                }

                assert.equal(signedTransaction.signature.length, 3);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
                await waitChainData('tx', result.transaction.txID);
                await wait(10);
            });

            it('should multi-sign a transaction by owner permission (permission id inside tx)', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx], {
                    permissionId: 0,
                });
                let signedTransaction = transaction as SignedTransaction;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i]);
                }

                assert.equal(signedTransaction.signature.length, 3);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
                await waitChainData('tx', result.transaction.txID);
                await wait(10);
            });

            it('should verify weight after multi-sign by owner permission', async function () {
                // create transaction and do multi-sign
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);

                // sign and verify sign weight
                let signedTransaction = transaction as SignedTransaction;
                let signWeight;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i], 0);
                    signWeight = await tronWeb.trx.getSignWeight(signedTransaction);
                    if (i < idxE - 1) {
                        assert.equal(signWeight.result.code, 'NOT_ENOUGH_PERMISSION');
                    }
                    assert.equal(signWeight.approved_list.length, i - idxS + 1);
                }

                // get approved list
                const approvedList = await tronWeb.trx.getApprovedList(signedTransaction);
                assert.isTrue(approvedList.approved_list.length === threshold);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
                await waitChainData('tx', result.transaction.txID);
                await wait(10);
            });

            it('should verify weight after multi-sign by owner permission (permission id inside tx)', async function () {
                // create transaction and do multi-sign
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx], {
                    permissionId: 0,
                });

                // sign and verify sign weight
                let signedTransaction = transaction as SignedTransaction;
                let signWeight;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i]);
                    signWeight = await tronWeb.trx.getSignWeight(signedTransaction);
                    if (i < idxE - 1) {
                        assert.equal(signWeight.result.code, 'NOT_ENOUGH_PERMISSION');
                    }
                    assert.equal(signWeight.approved_list.length, i - idxS + 1);
                }

                // get approved list
                const approvedList = await tronWeb.trx.getApprovedList(signedTransaction);
                assert.isTrue(approvedList.approved_list.length === threshold);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
            });

            it('should multi-sign a transaction with no permission error by owner permission', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalance(10e5, 3, 'BANDWIDTH', accounts.b58[ownerIdx]);
                try {
                    await tronWeb.trx.multiSign(transaction, accounts.pks[ownerIdx] + '123', 2);
                } catch (e: any) {
                    assert.isTrue(e.message.indexOf('has no permission to sign') != -1);
                }
            });

            it('should multi-sign duplicated a transaction by owner permission', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalance(10e5, 3, 'BANDWIDTH', accounts.b58[ownerIdx]);
                try {
                    const signedTransaction = await tronWeb.trx.multiSign(transaction, accounts.pks[ownerIdx], 0);
                    await tronWeb.trx.multiSign(signedTransaction, accounts.pks[ownerIdx], 0);
                } catch (e: any) {
                    assert.isTrue(e.message.indexOf('already sign transaction') != -1);
                }
            });

            it('should multi-sign a transaction by active permission', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);
                let signedTransaction = transaction as SignedTransaction;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i], 2);
                }

                assert.equal(signedTransaction.signature.length, 3);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
                await waitChainData('tx', result.transaction.txID);
                await wait(10);
            });

            it('should multi-sign a transaction by active permission (permission id inside tx)', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx], {
                    permissionId: 2,
                });
                let signedTransaction = transaction as SignedTransaction;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i]);
                }

                assert.equal(signedTransaction.signature.length, 3);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
                await waitChainData('tx', result.transaction.txID);
                await wait(10);
            });

            it('should verify weight after multi-sign by active permission', async function () {
                // create transaction and do multi-sign
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);

                // sign and verify sign weight
                let signedTransaction = transaction as SignedTransaction;
                let signWeight;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i], 2);
                    signWeight = await tronWeb.trx.getSignWeight(signedTransaction, 2);
                    if (i < idxE - 1) {
                        assert.equal(signWeight.result.code, 'NOT_ENOUGH_PERMISSION');
                    }
                    assert.equal(signWeight.approved_list.length, i - idxS + 1);
                }

                // get approved list
                const approvedList = await tronWeb.trx.getApprovedList(signedTransaction);
                assert.isTrue(approvedList.approved_list.length === threshold);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
                await waitChainData('tx', result.transaction.txID);
                await wait(10);
            });

            it('should verify weight after multi-sign by active permission (permission id inside tx)', async function () {
                // create transaction and do multi-sign
                const transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx], {
                    permissionId: 2,
                });

                // sign and verify sign weight
                let signedTransaction = transaction as SignedTransaction;
                let signWeight;
                for (let i = idxS; i < idxE; i++) {
                    signedTransaction = await tronWeb.trx.multiSign(signedTransaction, accounts.pks[i]);
                    signWeight = await tronWeb.trx.getSignWeight(signedTransaction);
                    if (i < idxE - 1) {
                        assert.equal(signWeight.result.code, 'NOT_ENOUGH_PERMISSION');
                    }
                    assert.equal(signWeight.approved_list.length, i - idxS + 1);
                }

                // get approved list
                const approvedList = await tronWeb.trx.getApprovedList(signedTransaction);
                assert.isTrue(approvedList.approved_list.length === threshold);

                // broadcast multi-sign transaction
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
            });

            it('should multi-sign a transaction with no permission error by active permission', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalance(10e5, 3, 'BANDWIDTH', accounts.b58[ownerIdx]);
                try {
                    await tronWeb.trx.multiSign(transaction, accounts.pks[ownerIdx] + '123', 2);
                } catch (e: any) {
                    assert.isTrue(e.message.indexOf('has no permission to sign') != -1);
                }
            });

            it('should multi-sign duplicated a transaction by active permission', async function () {
                const transaction = await tronWeb.transactionBuilder.freezeBalance(10e5, 3, 'BANDWIDTH', accounts.b58[ownerIdx]);
                try {
                    const signedTransaction = await tronWeb.trx.multiSign(transaction, accounts.pks[ownerIdx], 2);
                    await tronWeb.trx.multiSign(signedTransaction, accounts.pks[ownerIdx], 2);
                } catch (e: any) {
                    assert.isTrue(e.message.indexOf('already sign transaction') != -1);
                }
            });

            it('should multi-sign a transaction with permission error by both owner and active permission', async function () {
                try {
                    const transaction = await tronWeb.transactionBuilder.freezeBalance(
                        10e5,
                        3,
                        'BANDWIDTH',
                        accounts.b58[ownerIdx]
                    );
                    const signedTransaction = await tronWeb.trx.multiSign(transaction, accounts.pks[ownerIdx], 0);
                    await tronWeb.trx.multiSign(signedTransaction, accounts.pks[ownerIdx], 2);
                } catch (e: any) {
                    assert.isTrue(e.message.indexOf('not contained of permission') != -1);
                }
            });

            it('should multi-sign a transaction with wrong permission id error', async function () {
                try {
                    const transaction = await tronWeb.transactionBuilder.freezeBalance(
                        10e5,
                        3,
                        'BANDWIDTH',
                        accounts.b58[ownerIdx]
                    );
                    await tronWeb.trx.multiSign(transaction, accounts.pks[ownerIdx], 1);
                } catch (e: any) {
                    assert.isTrue(
                        e.message.indexOf("permission isn't exit") != -1 ||
                            e.message.indexOf('Permission for this, does not exist!') != -1
                    );
                }
            });
        });

        describe('#multiSign (getSignWeight transaction validation)', function () {
            const ownerIdx = 15;

            // A copy of `original` with Permission_id set and `tamper` applied, whose
            // txID/raw_data_hex are recomputed so the result is internally consistent —
            // the shape a malicious fullNode would return to pass a self-referential check.
            function tamperedCopy<T extends Transaction>(original: T, tamper: (rawData: T['raw_data']) => void): T {
                const tampered = deepCopyJson<T>(original);
                tampered.raw_data.contract[0].Permission_id = 2;
                tamper(tampered.raw_data);
                const pb = txJsonToPb(tampered);
                tampered.txID = txPbToTxID(pb).replace(/^0x/, '');
                tampered.raw_data_hex = txPbToRawDataHex(pb).toLowerCase();
                return tampered;
            }

            it('should reject a transaction substituted by the fullNode', async function () {
                const signerPk = accounts.pks[ownerIdx];
                const signerAddress = tronWeb.address
                    .toHex(tronWeb.address.fromPrivateKey(signerPk) as string)
                    .toLowerCase();

                // No Permission_id on the tx + a positive permissionId routes multiSign
                // through getSignWeight and the adopt-returned-transaction path.
                const original = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);
                // A different, internally-consistent transaction the node "returns" instead.
                const substituted = await tronWeb.transactionBuilder.freezeBalanceV2(99e5, 'BANDWIDTH', accounts.b58[ownerIdx]);

                const spy = vi.spyOn(tronWeb.trx, 'getSignWeight').mockResolvedValue({
                    result: { code: 'NOT_ENOUGH_PERMISSION', message: '' },
                    permission: { keys: [{ address: signerAddress, weight: 1 }] },
                    approved_list: [],
                    current_weight: 0,
                    transaction: { transaction: substituted },
                } as any);

                try {
                    await assertThrow(tronWeb.trx.multiSign(original, signerPk, 2), 'Invalid transaction provided');
                } finally {
                    spy.mockRestore();
                }
            });

            it('should reject a returned transaction whose expiration was extended by the fullNode', async function () {
                const signerPk = accounts.pks[ownerIdx];
                const signerAddress = tronWeb.address
                    .toHex(tronWeb.address.fromPrivateKey(signerPk) as string)
                    .toLowerCase();

                const original = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);
                // Identical contract params, but expiration stretched by an hour.
                const tampered = tamperedCopy(original, (rawData) => {
                    rawData.expiration += 3600 * 1000;
                });

                const spy = vi.spyOn(tronWeb.trx, 'getSignWeight').mockResolvedValue({
                    result: { code: 'NOT_ENOUGH_PERMISSION', message: '' },
                    permission: { keys: [{ address: signerAddress, weight: 1 }] },
                    approved_list: [],
                    current_weight: 0,
                    transaction: { transaction: tampered },
                } as any);

                try {
                    await assertThrow(tronWeb.trx.multiSign(original, signerPk, 2), 'Invalid transaction provided');
                } finally {
                    spy.mockRestore();
                }
            });

            it('should reject a returned transaction whose ref block was substituted by the fullNode', async function () {
                const signerPk = accounts.pks[ownerIdx];
                const signerAddress = tronWeb.address
                    .toHex(tronWeb.address.fromPrivateKey(signerPk) as string)
                    .toLowerCase();

                const original = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);
                // Identical contract params, but anchored to a different ref block.
                const tampered = tamperedCopy(original, (rawData) => {
                    rawData.ref_block_bytes = rawData.ref_block_bytes === '0001' ? '0002' : '0001';
                    rawData.ref_block_hash = rawData.ref_block_hash === '95a2484e6b74b0e7' ? '95a2484e6b74b0e8' : '95a2484e6b74b0e7';
                });

                const spy = vi.spyOn(tronWeb.trx, 'getSignWeight').mockResolvedValue({
                    result: { code: 'NOT_ENOUGH_PERMISSION', message: '' },
                    permission: { keys: [{ address: signerAddress, weight: 1 }] },
                    approved_list: [],
                    current_weight: 0,
                    transaction: { transaction: tampered },
                } as any);

                try {
                    await assertThrow(tronWeb.trx.multiSign(original, signerPk, 2), 'Invalid transaction provided');
                } finally {
                    spy.mockRestore();
                }
            });

            it('should reject a returned transaction whose contract type was substituted by the fullNode', async function () {
                const signerPk = accounts.pks[ownerIdx];
                const signerAddress = tronWeb.address
                    .toHex(tronWeb.address.fromPrivateKey(signerPk) as string)
                    .toLowerCase();

                // WithdrawBalanceContract and CancelAllUnfreezeV2Contract both carry only
                // { owner_address }, so a node can return a self-consistent transaction of the
                // other type reusing the same params.
                const original = await tronWeb.transactionBuilder.withdrawBlockRewards(accounts.hex[ownerIdx]);
                const tampered = tamperedCopy(original, (rawData) => {
                    (rawData.contract[0] as any).type = 'CancelAllUnfreezeV2Contract';
                });

                const spy = vi.spyOn(tronWeb.trx, 'getSignWeight').mockResolvedValue({
                    result: { code: 'NOT_ENOUGH_PERMISSION', message: '' },
                    permission: { keys: [{ address: signerAddress, weight: 1 }] },
                    approved_list: [],
                    current_weight: 0,
                    transaction: { transaction: tampered },
                } as any);

                try {
                    await assertThrow(tronWeb.trx.multiSign(original, signerPk, 2), 'Invalid transaction provided');
                } finally {
                    spy.mockRestore();
                }
            });

            it('should reject when getSignWeight returns no transaction', async function () {
                const signerPk = accounts.pks[ownerIdx];
                const signerAddress = tronWeb.address
                    .toHex(tronWeb.address.fromPrivateKey(signerPk) as string)
                    .toLowerCase();

                const original = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[ownerIdx]);

                const spy = vi.spyOn(tronWeb.trx, 'getSignWeight').mockResolvedValue({
                    result: { code: 'NOT_ENOUGH_PERMISSION', message: '' },
                    permission: { keys: [{ address: signerAddress, weight: 1 }] },
                    approved_list: [],
                    current_weight: 0,
                } as any);

                try {
                    await assertThrow(tronWeb.trx.multiSign(original, signerPk, 2), 'Invalid transaction provided');
                } finally {
                    spy.mockRestore();
                }
            });
        });
    });

    // Block Test — read-only queries throughout.
    describe.concurrent('#Block Test', function () {
        describe('#getBlock', async function () {
            it('should get earliest or latest block', async function () {
                const earliestParentHash = '957dc2d350daecc7bb6a38f3938ebde0a0c1cedafe15f0edae4256a2907449f6';
                const blockType = ['earliest', 'latest'];
                let block;
                for (const type of blockType) {
                    block = await tronWeb.trx.getBlock(type);
                    if (type === 'earliest') {
                        assert.equal(earliestParentHash, block.block_header.raw_data.parentHash);
                    }
                    if (type === 'latest') {
                        assert.isNumber(block.block_header.raw_data.number);
                    }
                }
            });

            it('should throw no block identifier provided error', async function () {
                await assertThrow(tronWeb.trx.getBlock(false), 'No block identifier provided');
            });

            it('should throw block not found error', async function () {
                await assertThrow(tronWeb.trx.getBlock(10e10), 'Block not found');
            });

            it('should throw invalid block number provided error', async function () {
                await assertThrow(tronWeb.trx.getBlock(-1), 'Invalid block number provided');
            });
        });

        describe('#getBlockByHash', async function () {
            it('should get block by block hash (id)', async function () {
                const block = await tronWeb.trx.getBlock('latest');
                const blockByHash = await tronWeb.trx.getBlockByHash(block.blockID);
                assert.equal(block.blockID, blockByHash.blockID);
            });
        });

        describe('#getBlockByNumber', async function () {
            it('should get block by block number', async function () {
                const block = await tronWeb.trx.getBlock('latest');
                const blockByNumber = await tronWeb.trx.getBlockByNumber(block.block_header.raw_data.number);
                assert.equal(block.blockID, blockByNumber.blockID);
            });
        });

        describe('#getBlockRange', async function () {
            it('should get block by range', async function () {
                const blocks = await tronWeb.trx.getBlockRange(0, 5);
                assert.equal(blocks.length, 6);
            });

            it('should get invalid start or end error by range', async function () {
                const ranges: [number, number, string][] = [
                    [-1, 5, 'start'],
                    [1, -5, 'end'],
                ];
                for (const range of ranges) {
                    await assertThrow(tronWeb.trx.getBlockRange(range[0], range[1]), `Invalid ${range[2]} of range provided`);
                }
            });
        });

        describe('#getBlockTransactionCount', async function () {
            it("should get transaction count by block number, 'latest' or 'earliest'", async function () {
                const blockType = [1, 'latest', 'earliest'];
                for (const type of blockType) {
                    const count = await tronWeb.trx.getBlockTransactionCount(type);
                    assert.isNumber(count);
                }
            });
        });

        describe('#getCurrentBlock', async function () {
            it('should get current block', async function () {
                const block = await tronWeb.trx.getCurrentBlock();
                assert.isNumber(block.block_header.raw_data.number);
            });
        });

        describe('#getConfirmedCurrentBlock', async function () {
            it('should get confirmed current block', async function () {
                const block = await tronWeb.trx.getConfirmedCurrentBlock();
                assert.isNumber(block.block_header.raw_data.number);
            });
        });
    });

    // Transaction Test
    describe('#Transaction Test', function () {
        describe.concurrent('#send', async function () {
            const fromIdx = 19;
            const toIdx = 20;

            it('should send trx', async function () {

                const balanceBefore = await tronWeb.trx.getUnconfirmedBalance(accounts.hex[toIdx]);
                await tronWeb.trx.send(accounts.hex[toIdx], 10e5, {
                    privateKey: accounts.pks[fromIdx],
                    address: accounts.hex[fromIdx],
                });
                await waitChainData('balance', accounts.hex[toIdx], balanceBefore);
                const balanceAfter = await tronWeb.trx.getUnconfirmedBalance(accounts.hex[toIdx]);
                assert.equal(balanceAfter - balanceBefore, 10e5);
            });

            it('should throw invalid recipient provided error', async function () {
                await assertThrow(
                    tronWeb.trx.send('notValidAddress', 10e5, { privateKey: accounts.pks[fromIdx] }),
                    'Invalid recipient provided'
                );
            });

            it('should throw invalid amount provided error', async function () {
                await assertThrow(
                    tronWeb.trx.send(accounts.hex[toIdx], -1, { privateKey: accounts.pks[fromIdx] }),
                    'Invalid amount provided'
                );
            });
        });

        describe.concurrent('#sendTransaction', async function () {
            const fromIdx = 21;
            const toIdx = 22;

            it('should send trx', async function () {

                const balanceBefore = await tronWeb.trx.getUnconfirmedBalance(accounts.hex[toIdx]);
                await tronWeb.trx.sendTransaction(accounts.hex[toIdx], 10e5, { privateKey: accounts.pks[fromIdx] });
                await waitChainData('balance', accounts.hex[toIdx], balanceBefore);
                const balanceAfter = await tronWeb.trx.getUnconfirmedBalance(accounts.hex[toIdx]);
                assert.equal(balanceAfter - balanceBefore, 10e5);
            });

            it('should throw invalid recipient provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendTransaction('notValidAddress', 10e5, { privateKey: accounts.pks[fromIdx] }),
                    'Invalid recipient provided'
                );
            });

            it('should throw invalid amount provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendTransaction(accounts.hex[toIdx], -1, { privateKey: accounts.pks[fromIdx] }),
                    'Invalid amount provided'
                );
            });
        });

        describe.concurrent('#sendTrx', async function () {
            const fromIdx = 23;
            const toIdx = 24;

            it('should send trx', async function () {

                const balanceBefore = await tronWeb.trx.getUnconfirmedBalance(accounts.hex[toIdx]);
                await tronWeb.trx.sendTrx(accounts.hex[toIdx], 10e5, {
                    privateKey: accounts.pks[fromIdx],
                    address: accounts.hex[fromIdx],
                });
                await waitChainData('balance', accounts.hex[toIdx], balanceBefore);
                const balanceAfter = await tronWeb.trx.getUnconfirmedBalance(accounts.hex[toIdx]);
                assert.equal(balanceAfter - balanceBefore, 10e5);
            });

            it('should throw invalid recipient provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendTrx('notValidAddress', 10e5, { privateKey: accounts.pks[fromIdx] }),
                    'Invalid recipient provided'
                );
            });

            it('should throw invalid amount provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendTrx(accounts.hex[18], -1, { privateKey: accounts.pks[fromIdx] }),
                    'Invalid amount provided'
                );
            });
        });

        describe.skip('#freezeBalance', async function () {
            const idx = 25;
            // const receiverIdx = 26;

            it('should freeze balance for energy or bandwidth', async function () {

                let accountBefore = await tronWeb.trx.getAccount(accounts.hex[idx]);
                await tronWeb.trx.freezeBalance(10e5, 3, 'BANDWIDTH', {
                    privateKey: accounts.pks[idx],
                    address: accounts.hex[idx],
                });
                await waitChainData('freezeBp', accounts.hex[idx], 0);
                let accountAfter = await tronWeb.trx.getUnconfirmedAccount(accounts.hex[idx]);
                assert.equal(
                    (!accountBefore.frozen ? 0 : accountBefore.frozen[0].frozen_balance) + 10e5,
                    accountAfter.frozen[0].frozen_balance
                );

                accountBefore = accountAfter;
                await tronWeb.trx.freezeBalance(10e5, 3, 'ENERGY', { privateKey: accounts.pks[idx], address: accounts.hex[idx] });
                await waitChainData('freezeEnergy', accounts.hex[idx], 0);
                accountAfter = await tronWeb.trx.getUnconfirmedAccount(accounts.hex[idx]);
                assert.equal(
                    (!accountBefore.account_resource || !accountBefore.account_resource.frozen_balance_for_energy
                        ? 0
                        : accountBefore.account_resource.frozen_balance_for_energy.frozen_balance) + 10e5,
                    accountAfter.account_resource.frozen_balance_for_energy.frozen_balance
                );
            });

            it('should throw invalid resource provided: expected "BANDWIDTH" or "ENERGY" error', async function () {
                await assertThrow(
                    // @ts-ignore
                    tronWeb.trx.freezeBalance(10e8, 3, 'GAS', { privateKey: accounts.pks[idx], address: accounts.hex[idx] }),
                    'Invalid resource provided: Expected "BANDWIDTH" or "ENERGY"'
                );
            });

            it('should throw invalid amount provided error', async function () {
                await assertThrow(
                    tronWeb.trx.freezeBalance(-10, 3, 'BANDWIDTH', { privateKey: accounts.pks[idx], address: accounts.hex[idx] }),
                    'Invalid amount provided'
                );
            });

            it('should throw invalid duration provided, minimum of 3 days error', async function () {
                await assertThrow(
                    tronWeb.trx.freezeBalance(10e8, 2, 'BANDWIDTH', {
                        privateKey: accounts.pks[idx],
                        address: accounts.hex[idx],
                    }),
                    'Invalid duration provided, minimum of 3 days'
                );
            });
        });

        // skip since duration too long
        /**
        describe.skip("#unfreezeBalance", async function () {

            beforeAll(async function(){
                await tronWeb.trx.freezeBalance(10e5, 3, 'BANDWIDTH', {}, accounts.b58[15]);
                await tronWeb.trx.freezeBalance(10e5, 3, 'ENERGY', {}, accounts.b58[15]);
            });

            it('should unfreeze balance', async function () {
                let accountBefore = await tronWeb.trx.getUnconfirmedAccount(ADDRESS_HEX);
                await tronWeb.trx.unfreezeBalance('BANDWIDTH', {}, accounts.b58[15]);
                let accountAfter = await tronWeb.trx.getUnconfirmedAccount(ADDRESS_HEX);
                assert.equal(accountBefore.frozen[0].frozen_balance - 10e5, accountAfter.frozen[0].frozen_balance);

                accountBefore = accountAfter;
                await tronWeb.trx.unfreezeBalance('ENERGY', {}, accounts.b58[15]);
                accountAfter = await tronWeb.trx.getUnconfirmedAccount(ADDRESS_HEX);
                assert.equal(
                    accountBefore.account_resource.frozen_balance_for_energy.frozen_balance - 10e5,
                    accountAfter.account_resource.frozen_balance_for_energy.frozen_balance
                );
            });

            it('should throw invalid resource provided: expected "BANDWIDTH" or "ENERGY" error', async function () {
                await assertThrow(
                    tronWeb.trx.unfreezeBalance(10e8, 3, 'GAS', {}, accounts.b58[15]),
                    'Invalid resource provided: Expected "BANDWIDTH" or "ENERGY"'
                );
            });

        });
        */

        describe('#broadcast', async function () {
            const idx = 26;
            let transaction: Transaction;
            let signedTransaction: SignedTransaction;

            beforeAll(async function () {
                transaction = await tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.b58[idx]);
                signedTransaction = await tronWeb.trx.sign(transaction, accounts.pks[idx]);
            });

            it('should broadcast a transaction', async function () {
                const result = await tronWeb.trx.broadcast(signedTransaction);
                assert.isTrue(result.result);
                assert.equal(result.transaction.signature[0], signedTransaction.signature[0]);
            });

            it('should throw invalid transaction provided error', async function () {
                // @ts-ignore
                await assertThrow(tronWeb.trx.broadcast(false), 'Invalid transaction provided');
            });

            it('should throw transaction is not signed error', async function () {
                // @ts-expect-error
                delete transaction.signature;
                // @ts-expect-error
                await assertThrow(tronWeb.trx.broadcast(transaction), 'Transaction is not signed');
            });
        });

        describe.concurrent('#broadcastHex', async function () {
            const idx = 26;

            it('should broadcast a hex transaction', async function () {
                const receiver = await tronWeb.createAccount();
                const transaction = await tronWeb.transactionBuilder.sendTrx(receiver.address.base58, 1e6, accounts.b58[idx]);
                const signedTransaction = await tronWeb.trx.sign(transaction, accounts.pks[idx]);
                const signedTransactionPb = tronWeb.utils.transaction.txJsonToPb(signedTransaction);
                signedTransactionPb.addSignature(Uint8Array.from(tronWeb.utils.code.hexStr2byteArray(signedTransaction.signature[0])), 0);
                const signedHexTransaction = tronWeb.utils.bytes.byteArray2hexStr(signedTransactionPb.serializeBinary());
                const result = await tronWeb.trx.broadcastHex(signedHexTransaction);
                assert.isTrue(result.result);
            });

            it('should throw invalid hex transaction provided error', async function () {
                // @ts-ignore
                await assertThrow(tronWeb.trx.broadcastHex(false), 'Invalid hex transaction provided');
            });
        });

        describe.concurrent('#getTransaction', async function () {
            const idx = 26;
            let transaction: Transaction;

            beforeAll(async function () {

                transaction = (
                    await broadcaster(
                        tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.hex[idx]),
                        accounts.pks[idx]
                    )
                ).transaction;
                await waitChainData('tx', transaction.txID);
            });

            it('should get transaction by id', async function () {
                const tx = await tronWeb.trx.getTransaction(transaction.txID);
                assert.equal(tx.txID, transaction.txID);
            });

            it('should throw transaction not found error', async function () {
                await assertThrow(
                    tronWeb.trx.getTransaction('a8813981b1737d9caf7d51b200760a16c9cdbc826fa8de102386af898048cbe5'),
                    'Transaction not found'
                );
            });
        });

        describe('#getTransactionFromBlock', async function () {
            const idx = 26;
            let transaction: Transaction;
            let currBlockNum: number;

            beforeAll(async function () {
                await wait(5); // wait for new clear block generated in tre
                const receipt = await broadcaster(
                    tronWeb.transactionBuilder.sendTrx(accounts.hex[idx], 1),
                );
                transaction = receipt.transaction;
                await wait(3);
                const transactionInfo = await tronWeb.trx.getUnconfirmedTransactionInfo(transaction.txID);
                currBlockNum = transactionInfo.blockNumber;
            });

            it('should get transaction from block', async function () {
                while (true) {
                    try {
                        const tx = await tronWeb.trx.getTransactionFromBlock(currBlockNum, 0);
                        assert.equal(tx.txID, transaction.txID);
                        break;
                    } catch (e: any) {
                        if (e.message === 'Transaction not found in block') {
                            await wait(3);
                            continue;
                        } else if (e.message === 'Block not found') {
                            await wait(3);
                            continue;
                        } else {
                            throw new Error(e.message);
                        }
                    }
                }
            });

            it('should throw transaction not found error by transaction from block', async function () {
                // find a guaranteed-empty block: mine on demand and scan what got
                // mined — blocks are immutable, so once an empty one exists the
                // assertion can't be raced by other suites' broadcasts
                let emptyBlockNum: number | undefined;
                for (let attempt = 0; attempt < 10 && emptyBlockNum === undefined; attempt++) {
                    const before = (await tronWeb.trx.getCurrentBlock()).block_header.raw_data.number;
                    await createEmptyBlock(tronWeb);
                    const after = (await tronWeb.trx.getCurrentBlock()).block_header.raw_data.number;
                    for (let n = after; n > before; n--) {
                        const block = await tronWeb.trx.getBlockByNumber(n);
                        if (!block.transactions || !block.transactions.length) {
                            emptyBlockNum = n;
                            break;
                        }
                    }
                }
                assert.isDefined(emptyBlockNum);
                await assertThrow(tronWeb.trx.getTransactionFromBlock(emptyBlockNum as number, 0), 'Transaction not found in block');
            });

            it('should throw block not found error by transaction from block', async function () {
                await assertThrow(tronWeb.trx.getTransactionFromBlock(currBlockNum + 50, 0), 'Block not found');
            });

            it('should throw invalid index error by transaction from block', async function () {
                const account = await tronWeb.createAccount();
                const receipt = await broadcaster(
                    tronWeb.transactionBuilder.sendTrx(account.address.base58, 1, accounts.b58[idx]),
                    accounts.pks[idx]
                );
                let blockNum;
                do {
                    await wait(3);
                    const transactionInfo = await tronWeb.trx.getUnconfirmedTransactionInfo(receipt.transaction.txID);
                    blockNum = transactionInfo.blockNumber;
                } while (!blockNum);
                await assertThrow(tronWeb.trx.getTransactionFromBlock(blockNum, -1), 'Invalid transaction index provided');
            });
        });

        describe.concurrent('#getTransactionsFromBlock', async function () {
            const idx = 26;
            let currBlockNum: number;

            beforeAll(async function () {
                const receipt = await tronWeb.trx.sendTrx(accounts.hex[idx], 1e6);
                await wait(3);
                const transaction = await tronWeb.trx.getUnconfirmedTransactionInfo(receipt.txid);
                currBlockNum = transaction.blockNumber;
            });

            it('should get transactions from block', async function () {
                for (let i = currBlockNum; i < currBlockNum + 3; ) {
                    try {
                        const txs = await tronWeb.trx.getTransactionsFromBlock(i);
                        assert.isArray(txs);
                        if (txs.length > 0) {
                            break;
                        } else {
                            i++;
                            continue;
                        }
                    } catch (e: any) {
                        if (e.message === 'Block not found') {
                            await wait(3);
                            continue;
                        } else {
                            throw new Error(e.message);
                        }
                    }
                }
            });

            it('should throw block not found error by transactions from block', async function () {
                await assertThrow(tronWeb.trx.getTransactionsFromBlock(currBlockNum + 50), 'Block not found');
            });
        });

        describe.concurrent('#getTransactionInfo (Confirmed)', async function () {
            const idx = 26;
            let transaction: Transaction;

            beforeAll(async function () {
                transaction = (
                    await broadcaster(
                        tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.hex[idx]),
                        accounts.pks[idx]
                    )
                ).transaction;
            });

            it('should get transaction info by id', async function () {

                while (true) {
                    const tx = await tronWeb.trx.getTransactionInfo(transaction.txID);
                    if (Object.keys(tx).length === 0) {
                        await wait(3);
                        continue;
                    } else {
                        assert.equal(tx.id, transaction.txID);
                        break;
                    }
                }
            });
        });

        describe.concurrent('#geUnconfirmedTransactionInfo', async function () {
            const idx = 25;
            let transaction: Transaction;

            beforeAll(async function () {
                transaction = (
                    await broadcaster(
                        tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.hex[idx]),
                        accounts.pks[idx]
                    )
                ).transaction;
                await waitChainData('tx', transaction.txID);
            });

            it('should get unconfirmed transaction by id', async function () {
                await wait(3);
                const tx = await tronWeb.trx.getUnconfirmedTransactionInfo(transaction.txID);
                assert.equal(tx.id, transaction.txID);
            });

            it('should return empty object', async function () {
                const ret = await tronWeb.trx.getUnconfirmedTransactionInfo('a8813981b1737d9caf7d51b200760a16c9cdbc826fa8de102386af898048cbe5');
                // @ts-expect-error
                assert.deepEqual(ret, {})
            });
        });

        describe('#getConfirmedTransaction', async function () {
            const idx = 26;
            let transaction: Transaction;

            beforeAll(async function () {
                transaction = (
                    await broadcaster(
                        tronWeb.transactionBuilder.freezeBalanceV2(10e5, 'BANDWIDTH', accounts.hex[idx]),
                        accounts.pks[idx]
                    )
                ).transaction;
            });

            it('should get confirmed transaction by tx id', async function () {

                while (true) {
                    try {
                        const tx = await tronWeb.trx.getConfirmedTransaction(transaction.txID);
                        assert.equal(tx.txID, transaction.txID);
                        break;
                    } catch (e: any) {
                        if (e.message === 'Transaction not found') {
                            await wait(3);
                            continue;
                        } else {
                            throw new Error(e.message);
                        }
                    }
                }
            });
        });
    });

    // TRC 10 Token Test — each nested suite issues its token from its own account
    // (an account can issue only one TRC10), so the group runs concurrently.
    describe.concurrent('#Token Test', function () {
        describe('#sendAsset', async function () {
            let token: Record<string, Token>;
            const fromIdx = 27;
            const toIdx = 28;

            beforeAll(async function () {

                const options = getTokenOptions();
                const transaction = await tronWeb.transactionBuilder.createToken(options, accounts.hex[fromIdx]);
                await broadcaster(null, accounts.pks[fromIdx], transaction);
                await waitChainData('token', accounts.hex[fromIdx]);
                token = await tronWeb.trx.getTokensIssuedByAddress(accounts.hex[fromIdx]);
            });

            it('should send trx by to address and verify account balance', async function () {

                const assetBefore = (await tronWeb.trx.getUnconfirmedAccount(accounts.hex[toIdx])).assetV2;
                await waitChainData('tokenById', token[Object.keys(token)[0]]['id']);
                await tronWeb.trx.sendAsset(accounts.hex[toIdx], 10e4, token[Object.keys(token)[0]]['id'], {
                    privateKey: accounts.pks[fromIdx],
                    address: accounts.hex[fromIdx],
                });

                await waitChainData('sendToken', accounts.hex[toIdx], !assetBefore ? 0 : assetBefore[0].value);
                const assetAfter = (await tronWeb.trx.getUnconfirmedAccount(accounts.hex[toIdx])).assetV2;
                assert.equal(!assetBefore ? 0 : assetBefore[0].value, assetAfter[0].value - 10e4);
            });

            it('should throw invalid recipient provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendAsset('notValidAddress', 10e4, token[Object.keys(token)[0]]['id'], {
                        privateKey: accounts.pks[fromIdx],
                        address: accounts.hex[fromIdx],
                    }),
                    'Invalid recipient provided'
                );
            });

            it('should throw invalid amount provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendAsset(accounts.hex[toIdx], -10, token[Object.keys(token)[0]]['id'], {
                        privateKey: accounts.pks[fromIdx],
                        address: accounts.hex[fromIdx],
                    }),
                    'Invalid amount provided'
                );
            });

            it('should throw invalid token ID provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendAsset(
                        accounts.hex[toIdx],
                        10e4,
                        // @ts-ignore
                        {},
                        { privateKey: accounts.pks[fromIdx], address: accounts.hex[fromIdx] }
                    ),
                    'Invalid token ID provided'
                );
            });

            it('should throw cannot transfer tokens to the same account provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendAsset(accounts.hex[fromIdx], 10e4, token[Object.keys(token)[0]]['id'], {
                        privateKey: accounts.pks[fromIdx],
                        address: accounts.hex[fromIdx],
                    }),
                    'Cannot transfer tokens to the same account'
                );
            });
        });

        describe('#sendToken', async function () {
            let token: Record<string, Token>;
            const fromIdx = 60;
            const toIdx = 61;

            beforeAll(async function () {

                const options = getTokenOptions();
                const transaction = await tronWeb.transactionBuilder.createToken(options, accounts.hex[fromIdx]);
                await broadcaster(null, accounts.pks[fromIdx], transaction);
                await waitChainData('token', accounts.hex[fromIdx]);
                token = await tronWeb.trx.getTokensIssuedByAddress(accounts.hex[fromIdx]);
            });

            it('should send trx by to address and verify account balance', async function () {

                const assetBefore = (await tronWeb.trx.getUnconfirmedAccount(accounts.hex[toIdx])).assetV2;
                // transfer from account 10 to 11
                await tronWeb.trx.sendToken(accounts.hex[toIdx], 10e4, token[Object.keys(token)[0]]['id'], {
                    privateKey: accounts.pks[fromIdx],
                    address: accounts.hex[fromIdx],
                });
                await waitChainData('sendToken', accounts.hex[toIdx], !assetBefore ? 0 : assetBefore[0].value);
                const assetAfter = (await tronWeb.trx.getUnconfirmedAccount(accounts.hex[toIdx])).assetV2;

                assert.equal(
                    !assetBefore ? 0 : assetBefore[0].value,
                    assetAfter[0].value - 10e4,
                    `assetBefore:${assetBefore} vs assetAfter ${assetAfter}`
                );
            });

            it('should throw invalid recipient provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendToken('notValidAddress', 10e4, token[Object.keys(token)[0]]['id'], {
                        privateKey: accounts.pks[fromIdx],
                        address: accounts.hex[fromIdx],
                    }),
                    'Invalid recipient provided'
                );
            });

            it('should throw invalid amount provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendToken(accounts.hex[toIdx], -10, token[Object.keys(token)[0]]['id'], {
                        privateKey: accounts.pks[fromIdx],
                        address: accounts.hex[fromIdx],
                    }),
                    'Invalid amount provided'
                );
            });

            it('should throw invalid token ID provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendAsset(
                        accounts.hex[toIdx],
                        10e4,
                        // @ts-ignore
                        {},
                        { privateKey: accounts.pks[fromIdx], address: accounts.hex[fromIdx] }
                    ),
                    'Invalid token ID provided'
                );
            });

            it('should throw cannot transfer tokens to the same account provided error', async function () {
                await assertThrow(
                    tronWeb.trx.sendAsset(accounts.hex[fromIdx], 10e4, token[Object.keys(token)[0]]['id'], {
                        privateKey: accounts.pks[fromIdx],
                        address: accounts.hex[fromIdx],
                    }),
                    'Cannot transfer tokens to the same account'
                );
            });
        });

        describe('#getTokenFromID', async function () {
            const idx = 26;

            beforeAll(async function () {

                const options = getTokenOptions();
                const transaction = await tronWeb.transactionBuilder.createToken(options, accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);
                await waitChainData('token', accounts.hex[idx]);
            });

            it('should get token by name', async function () {
                const tokens = await tronWeb.trx.listTokens(5, 0);
                for (const token of tokens) {
                    const tk = await tronWeb.trx.getTokenFromID(token.id);
                    assert.equal(tk.id, token.id);
                }
            });

            it('should throw invalid token ID provided error', async function () {
                // @ts-ignore
                await assertThrow(tronWeb.trx.getTokenFromID({}), 'Invalid token ID provided');
            });

            it('should throw token does not exist error', async function () {
                await assertThrow(tronWeb.trx.getTokenFromID(1234565), 'Token does not exist');
            });
        });

        describe('#getTokenByID', async function () {
            const idx = 48;
            let options: any;

            beforeAll(async function () {

                options = getTokenOptions();
                const transaction = await tronWeb.transactionBuilder.createToken(options, accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);
                await waitChainData('token', accounts.hex[idx]);
            });

            it('should get token by name', async function () {
                const tokens = ([] as any[]).concat(await tronWeb.trx.getTokenListByName(options.name));
                for (const token of tokens) {
                    const tk = await tronWeb.trx.getTokenByID(token.id);
                    assert.equal(tk.id, token.id);
                }
            });

            it('should throw invalid token ID provided error', async function () {
                try {
                    // @ts-ignore
                    tronWeb.trx.getTokenByID({})
                } catch (e: any) {
                    assert.equal(e.message, 'Invalid token ID provided');
                }
            });

            it('should throw token does not exist error', async function () {
                await assertThrow(tronWeb.trx.getTokenByID(1234565), 'Token does not exist');
            });
        });

        describe('#getTokensIssuedByAddress', async function () {
            const idx = 49;

            beforeAll(async function () {

                const options = getTokenOptions();
                const transaction = await tronWeb.transactionBuilder.createToken(options, accounts.hex[idx]);
                await broadcaster(null, accounts.pks[idx], transaction);
                await waitChainData('token', accounts.hex[idx]);
            });

            it('should get token by issued address', async function () {
                const tokens = await tronWeb.trx.listTokens(5, 0);
                for (const token of tokens) {
                    const tk = await tronWeb.trx.getTokensIssuedByAddress(token.owner_address);
                    assert.equal(tk[Object.keys(tk)[0]]['id'], token.id);
                }
            });

            it('should throw invalid address provided error', async function () {
                await assertThrow(tronWeb.trx.getTokensIssuedByAddress('abcdefghijklmn'), 'Invalid address provided');
            });
        });

        describe('#listTokens', async function () {
            it('should list all tokens by limit', async function () {
                const tokens = await tronWeb.trx.listTokens(10, 0);
                assert.isArray(tokens);
                for (const token of tokens) {
                    assert.isDefined(token.id);
                }
            });

            it('should throw invalid limit provided error', async function () {
                await assertThrow(tronWeb.trx.listTokens(-1, 0), 'Invalid limit provided');
            });

            it('should throw invalid offset provided error', async function () {
                await assertThrow(tronWeb.trx.listTokens(5, -1), 'Invalid offset provided');
            });
        });

        describe('#parseToken', async function () {
            it('should list all tokens by limit', async function () {
                const tokens = await tronWeb.trx.listTokens(10, 0);
                for (const token of tokens) {
                    const cloneToken = JSON.parse(JSON.stringify(token));
                    token.name = tronWeb.fromUtf8(token.name);
                    token.abbr = tronWeb.fromUtf8(token.abbr);
                    token.description = token.description && tronWeb.fromUtf8(token.description);
                    token.url = tronWeb.fromUtf8(token.url);

                    const tk = tronWeb.trx._parseToken(token);
                    assert.equal(tk.name, cloneToken.name);
                    assert.equal(tk.abbr, cloneToken.abbr);
                    assert.equal(tk.description, cloneToken.description);
                    assert.equal(tk.url, cloneToken.url);
                }
            });
        });
    });

    // Exchange Test — the three suites use disjoint account ranges.
    describe.concurrent('#Exchange Test', function () {
        describe('#listExchanges', async function () {
            const idxS = 33;
            const idxE = 35;
            const toIdx = 35;

            beforeAll(async function () {

                const tokenNames = [];

                // create token
                for (let i = idxS; i < idxE; i++) {
                    const options = getTokenOptions();
                    const transaction = await tronWeb.transactionBuilder.createToken(options, accounts.hex[i]);
                    await broadcaster(null, accounts.pks[i], transaction);
                    await waitChainData('token', accounts.hex[i]);
                    const token = await tronWeb.trx.getTokensIssuedByAddress(accounts.hex[i]);
                    await waitChainData('tokenById', token[Object.keys(token)[0]]['id']);
                    await broadcaster(
                        null,
                        accounts.pks[i],
                        await tronWeb.transactionBuilder.sendToken(
                            accounts.hex[toIdx],
                            10e4,
                            token[Object.keys(token)[0]]['id'],
                            token[Object.keys(token)[0]]['owner_address']
                        )
                    );
                    await waitChainData('sendToken', accounts.hex[toIdx], 0);
                    tokenNames.push(token[Object.keys(token)[0]]['id']);
                }
                await broadcaster(
                    null,
                    accounts.pks[toIdx],
                    await tronWeb.transactionBuilder.createTokenExchange(
                        tokenNames[0],
                        10e3,
                        tokenNames[1],
                        10e3,
                        accounts.hex[toIdx]
                    )
                );
            });

            it('should get exchange by id', async function () {
                const exchanges = await tronWeb.trx.listExchanges();
                assert.isArray(exchanges);
                for (const exchange of exchanges) {
                    assert.isDefined(exchange.exchange_id);
                }
            });
        });

        describe('#listExchangesPaginated', async function () {
            const idxS = 36;
            const idxE = 38;
            const toIdx = 38;

            beforeAll(async function () {

                const tokenNames = [];

                // create token
                for (let i = idxS; i < idxE; i++) {
                    const options = getTokenOptions();
                    const transaction = await tronWeb.transactionBuilder.createToken(options, accounts.hex[i]);
                    await broadcaster(null, accounts.pks[i], transaction);
                    await waitChainData('token', accounts.hex[i]);
                    const token = await tronWeb.trx.getTokensIssuedByAddress(accounts.hex[i]);
                    await waitChainData('tokenById', token[Object.keys(token)[0]]['id']);
                    await broadcaster(
                        null,
                        accounts.pks[i],
                        await tronWeb.transactionBuilder.sendToken(
                            accounts.hex[toIdx],
                            10e4,
                            token[Object.keys(token)[0]]['id'],
                            token[Object.keys(token)[0]]['owner_address']
                        )
                    );
                    await waitChainData('sendToken', accounts.hex[toIdx], 0);
                    tokenNames.push(token[Object.keys(token)[0]]['id']);
                }

                await broadcaster(
                    null,
                    accounts.pks[toIdx],
                    await tronWeb.transactionBuilder.createTokenExchange(
                        tokenNames[0],
                        10e3,
                        tokenNames[1],
                        10e3,
                        accounts.hex[toIdx]
                    )
                );
            });

            it('should get exchange by id', async function () {
                const exchanges = await tronWeb.trx.listExchangesPaginated(10, 0);
                assert.isArray(exchanges);
                assert.isTrue(exchanges.length > 0);
                for (const exchange of exchanges) {
                    assert.isDefined(exchange.exchange_id);
                }
            });
        });

        describe('#getExchangeByID', async function () {
            const idxS = 39;
            const idxE = 41;
            const toIdx = 41;
            let exchanges: Exchange[];

            beforeAll(async function () {

                const tokenNames = [];

                // create token
                for (let i = idxS; i < idxE; i++) {
                    const options = getTokenOptions();
                    await broadcaster(
                        null,
                        accounts.pks[i],
                        await tronWeb.transactionBuilder.createToken(options, accounts.hex[i])
                    );
                    await waitChainData('token', accounts.hex[i]);
                    const token = await tronWeb.trx.getTokensIssuedByAddress(accounts.hex[i]);
                    await waitChainData('tokenById', token[Object.keys(token)[0]]['id']);
                    await broadcaster(
                        null,
                        accounts.pks[i],
                        await tronWeb.transactionBuilder.sendToken(
                            accounts.hex[toIdx],
                            10e4,
                            token[Object.keys(token)[0]]['id'],
                            token[Object.keys(token)[0]]['owner_address']
                        )
                    );
                    await waitChainData('sendToken', accounts.hex[toIdx], 0);
                    tokenNames.push(token[Object.keys(token)[0]]['id']);
                }

                await broadcaster(
                    null,
                    accounts.pks[toIdx],
                    await tronWeb.transactionBuilder.createTokenExchange(
                        tokenNames[0],
                        10e3,
                        tokenNames[1],
                        10e3,
                        accounts.hex[toIdx]
                    )
                );

                exchanges = await tronWeb.trx.listExchanges();
            });

            it('should get exchange by id', async function () {
                for (const exchange of exchanges) {
                    const ex = await tronWeb.trx.getExchangeByID(exchange.exchange_id);
                    assert.equal(ex.exchange_id, exchange.exchange_id);
                }
            });
        });
    });

    // Proposal Test — proposals are created with pairwise-distinct parameters, so
    // the concurrent genesis broadcasts can't collide on txID.
    describe.concurrent('#Proposal Test', async function () {
        describe('#getChainParameters', async function () {
            it('should get proposal list', async function () {
                const params = await tronWeb.trx.getChainParameters();
                assert.isArray(params);
                assert.isDefined(params[0].key);
            });
        });

        describe('#getProposal', async function () {
            let proposals: Proposal[];

            beforeAll(async function () {
                // create proposal
                const parameters = [
                    { key: 0, value: 100000 },
                    { key: 1, value: 2 },
                ];
                await broadcaster(
                    null,
                    PRIVATE_KEY,
                    await tronWeb.transactionBuilder.createProposal(parameters[0], ADDRESS_BASE58)
                );

                proposals = await tronWeb.trx.listProposals();
            });

            it('should get proposal by id', async function () {
                for (const proposal of proposals) {
                    const ps = await tronWeb.trx.getProposal(proposal.proposal_id);
                    assert.equal(ps.proposal_id, proposal.proposal_id);
                }
            });

            it('should throw invalid proposalID provided error', async function () {
                await assertThrow(tronWeb.trx.getProposal(-1), 'Invalid proposalID provided');
            });
        });

        describe('#listProposals', async function () {
            beforeAll(async function () {
                // create proposal
                for (let i = 0; i < 5; i++) {
                    const parameters = [
                        { key: i + 1, value: 100000 },
                        { key: i + 2, value: 2 },
                    ];
                    await broadcaster(
                        null,
                        PRIVATE_KEY,
                        await tronWeb.transactionBuilder.createProposal(parameters[0], ADDRESS_BASE58)
                    );
                }
            });

            it('should list seeds node', async function () {
                const proposals = await tronWeb.trx.listProposals();
                for (const proposal of proposals) {
                    assert.isDefined(proposal.proposal_id);
                    assert.isDefined(proposal.proposer_address);
                }
            });
        });
    });

    // Contract Test
    describe.concurrent('#getContract', async function () {
        const idx = 42;
        let transaction: CreateSmartContractTransaction;

        beforeAll(async function () {

            transaction = await tronWeb.transactionBuilder.createSmartContract(
                {
                    abi: testRevertContract.abi,
                    bytecode: testRevertContract.bytecode,
                },
                accounts.hex[idx]
            );
            await broadcaster(null, accounts.pks[idx], transaction);
            await waitChainData('contract', transaction.contract_address);
        });

        it('should get contract by contract address', async function () {
            const contract = await tronWeb.trx.getContract(transaction.contract_address);
            assert.equal(contract.contract_address, transaction.contract_address);
        });

        it('should throw invalid contract address provided error', async function () {
            await assertThrow(tronWeb.trx.getContract('notAddress'), 'Invalid contract address provided');
        });

        it('should return empty object', async function () {
            const ret = await tronWeb.trx.getContract('417cbcc41052b59584d1ac9fc1ce39106533aa1d40');
            assert.deepEqual(ret, {});
        });

        it('should serve repeated lookups from the cache whatever the address format', async function () {
            const local = tronWebBuilder.createInstance();
            const request = local.fullNode.request.bind(local.fullNode);
            let contractRequests = 0;
            local.fullNode.request = <T>(...params: Parameters<typeof request>) => {
                if (params[0] === 'wallet/getcontract') contractRequests++;
                return request<T>(...params);
            };
            const hex = transaction.contract_address;
            const b58 = TronWeb.address.fromHex(hex);

            const first = await local.trx.getContract(b58);
            const second = await local.trx.getContract(b58);
            const third = await local.trx.getContract(hex);
            const fourth = await local.trx.getContract(hex.toUpperCase());

            assert.equal(contractRequests, 1);
            assert.equal(first.contract_address, hex);
            assert.strictEqual(second, first);
            assert.strictEqual(third, first);
            assert.strictEqual(fourth, first);
        });

        it('should not cache an answer that describes no contract', async function () {
            const local = tronWebBuilder.createInstance();
            const deploy = await local.transactionBuilder.createSmartContract(
                { abi: testRevertContract.abi, bytecode: testRevertContract.bytecode },
                accounts.hex[idx]
            );
            const hex = deploy.contract_address;
            const b58 = TronWeb.address.fromHex(hex);

            assert.deepEqual(await local.trx.getContract(b58), {});
            assert.deepEqual(await local.trx.getContract(hex), {});

            await broadcaster(null, accounts.pks[idx], deploy);
            await waitChainData('contract', hex);

            assert.equal((await local.trx.getContract(b58)).contract_address, hex);
            const contract = await local.contract().at(b58);
            assert.equal(contract.address, hex);
        });

        it('should evict the cached contract on clearABI whatever the address format', async function () {
            const local = tronWebBuilder.createInstance();
            const hex = transaction.contract_address;
            const b58 = TronWeb.address.fromHex(hex);
            const cache = (local.trx as any).cache.contracts as Record<string, unknown>;

            await local.trx.getContract(b58);
            assert.isDefined(cache[hex]);
            await local.transactionBuilder.clearABI(b58, accounts.hex[idx]);
            assert.isUndefined(cache[hex]);

            await local.trx.getContract(hex.toUpperCase());
            assert.isDefined(cache[hex]);
            await local.transactionBuilder.clearABI(hex.toUpperCase(), accounts.hex[idx]);
            assert.isUndefined(cache[hex]);
        });
    });

    describe.concurrent('#getContractInfo', async function () {
        const idx = 58;
        let transaction: CreateSmartContractTransaction;

        beforeAll(async function () {

            transaction = await tronWeb.transactionBuilder.createSmartContract(
                {
                    abi: testRevertContract.abi,
                    bytecode: testRevertContract.bytecode,
                },
                accounts.hex[idx]
            );
            await broadcaster(null, accounts.pks[idx], transaction);
            await waitChainData('contract', transaction.contract_address);
        });

        it('should get contract info by contract address', async function () {
            const contractInfo = await tronWeb.trx.getContractInfo(transaction.contract_address);
            assert.isDefined(contractInfo.runtimecode);
            assert.isDefined(contractInfo.contract_state);
            assert.isDefined(contractInfo.smart_contract);
        });

        it('should throw invalid contract address provided error', async function () {
            await assertThrow(tronWeb.trx.getContractInfo('notAddress'), 'Invalid contract address provided');
        });

        it('should return empty object', async function () {
            const ret = await tronWeb.trx.getContractInfo('417cbcc41052b59584d1ac9fc1ce39106533aa1d40');
            assert.deepEqual(ret, {});
        });
    });

    

    // Node Test
    describe.concurrent('#listNodes', async function () {
        it('should list seeds node', async function () {
            const nodes = await tronWeb.trx.listNodes();
            assert.isArray(nodes);
        });
    });

    describe.concurrent('#getNodeInfo', async function () {
        it('should return the node info HTTP response in both trx modes', async function () {
            for (const trx of [tronWeb.trx, tronWeb.trx.raw]) {
                const nodeInfo = await trx.getNodeInfo();
                assert.isNumber(nodeInfo.beginSyncNum);
                assert.isArray(nodeInfo.peerList);
                for (const peer of nodeInfo.peerList) {
                    assert.isBoolean(peer.active);
                }
                assert.isString(nodeInfo.configNodeInfo.versionNum);
                assert.isArray(nodeInfo.machineInfo.memoryDescInfoList);
                assert.isNumber(nodeInfo.machineInfo.deadLockThreadCount);
                assert.isArray(nodeInfo.machineInfo.deadLockThreadInfoList);
                assert.isObject(nodeInfo.cheatWitnessInfoMap);
            }
        });
    });

    // SR Test
    describe.concurrent('#listSuperRepresentatives', async function () {
        it('should list super representatives', async function () {
            const srs = await tronWeb.trx.listSuperRepresentatives();
            assert.isArray(srs);

            for (const sr of srs) {
                assert.isDefined(sr.address);
            }
        });
    });

    describe.concurrent('#timeUntilNextVoteCycle', async function () {
        it('should get time util next vote cycle', async function () {
            const num = await tronWeb.trx.timeUntilNextVoteCycle();
            assert.isNumber(num);
        });
    });

    describe.concurrent('#getReward', async function () {
        it('should get the reward', async function () {
            const reward = await tronWeb.trx.getReward(accounts.b58[0]);
            assert.equal(reward, 0);
        });
    });

    describe.concurrent('#getUnconfirmedReward', async function () {
        it('should get the reward', async function () {
            const reward = await tronWeb.trx.getUnconfirmedReward(accounts.b58[0]);
            assert.equal(reward, 0);
        });
    });

    describe.concurrent('#getBrokerage', async function () {
        it('should get the brokerage', async function () {
            const brokerage = await tronWeb.trx.getBrokerage(accounts.hex[0]);
            assert.equal(brokerage, 20);
        });
    });

    describe.concurrent('#getUnconfirmedBrokerage', async function () {
        it('should get the brokerage', async function () {
            const brokerage = await tronWeb.trx.getUnconfirmedBrokerage(accounts.hex[0]);
            assert.equal(brokerage, 20);
        });
    });

    describe.concurrent('#getBandwidthPrices', async function () {
        it('should get bandwidth prices', async function () {
            const prices = await tronWeb.trx.getBandwidthPrices();
            assert.isString(prices);
        });
    });

    describe.concurrent('#getEnergyPrices', async function () {
        it('should get energy prices', async function () {
            const prices = await tronWeb.trx.getEnergyPrices();
            assert.isString(prices);
        });
    });

    describe.concurrent('#signMessageV2', async function () {
        tests.forEach(function (test) {
            it('signs a message "' + test.name + '"', async function () {
                const tronWeb = new TronWeb({ fullHost: FULL_NODE_API, privateKey: test.privateKey });
                const signature = await tronWeb.trx.signMessageV2(test.message);
                assert.equal(signature, test.signature, 'computes message signature');
            });
        });
    });

    describe.concurrent('#verifyMessageV2', async function () {
        tests.forEach(function (test) {
            it('signs a message "' + test.name + '"', async function () {
                const tronWeb = new TronWeb({ fullHost: FULL_NODE_API, privateKey: test.privateKey });
                const address = await tronWeb.trx.verifyMessageV2(test.message, test.signature);
                assert.equal(address, test.address, 'verifies message signature');
            });
        });
    });

    describe.concurrent('#getCurrentRefBlockParams', async function () {
        it('should fetch current ref block params', async () => {
            const result = await tronWeb.trx.getCurrentRefBlockParams();

            assert.equal(result.ref_block_bytes.length, 4, 'ref_block_bytes should be 4 hex characters');
            assert.isNotEmpty(result.ref_block_hash, 'ref_block_hash should not be empty');
            assert.isNumber(result.expiration, 'expiration should be number');
            assert.isNumber(result.timestamp, 'timestamp should be number');
        });

        it('should throw error when block data is missing required fields', async () => {
            const tronWebInstance = new TronWeb({ fullHost: 'https://tron.network' });

            try {
                await tronWebInstance.trx.getCurrentRefBlockParams();
            } catch (error: any) {
                assert.match(error.message, /Unable to get params:/, 'should throw unable to get params error');
            }
        });
    });

    describe.concurrent('#getNowWitnessList', async function () {
        it('should fetch now witness list', async () => {
            const witnesses = await tronWeb.trx.getNowWitnessList({
                offset: 0,
                limit: 10,
                visible: true,
                confirmed: true,
            });
            assert.isArray(witnesses, 'witnesses should be an array');
            const witness = witnesses[0];
            assert.isTrue(tronWeb.isAddress(witness.address));
            assert.isNumber(witness.voteCount);
            assert.isString(witness.url);
            assert.isNumber(witness.totalProduced);
            // assert.isNumber(witness.totalMissed);
            assert.isNumber(witness.latestBlockNum);
            assert.isNumber(witness.latestSlotNum);
            assert.isBoolean(witness.isJobs);
        });

        it('should fetch now witness list with default params', async () => {
            await tronWeb.trx.getNowWitnessList({});
        });

        it('should return [] when API returns empty object', async () => {
            class MockNode extends tronWebBuilder.providers.HttpProvider {
                async request<T>(_url: string, _data?: any, _method?: 'get' | 'post'): Promise<T> {
                    return {} as unknown as T;
                }
            }
            const tronWeb = new TronWeb({
                fullHost: new MockNode('https://mock.tron.network'),
            });
            const result = await tronWeb.trx.getNowWitnessList();
            assert.deepEqual(result, []);
        });

        it('should throw error for server returned error', async () => {
            class MockNode extends tronWebBuilder.providers.HttpProvider {
                async request<T>(_url: string, _data?: any, _method?: 'get' | 'post'): Promise<T> {
                    return {
                        Error: 'Some server error',
                    } as unknown as T;
                }
            }
            const tronWeb = new TronWeb({
                fullHost: new MockNode('https://mock.tron.network'),
            });
            await assertThrow(tronWeb.trx.getNowWitnessList({}), 'Some server error');
        });

        it('should throw error for invalid offset', async () => {
            await assertThrow(tronWeb.trx.getNowWitnessList({ offset: -1 }), 'Invalid offset: must be an integer >= 0');
        });

        it('should throw error for invalid limit', async () => {
            await assertThrow(tronWeb.trx.getNowWitnessList({ limit: 0 }), 'Invalid limit: must be an integer > 0');
        });

        it('should throw error for non-boolean visible', async () => {
            // @ts-expect-error testing invalid input
            await assertThrow(tronWeb.trx.getNowWitnessList({ visible: 'yes' }), 'Invalid visible: must be a boolean');
        });
    });
});
