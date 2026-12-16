import { afterEach, describe, expect, it, vi } from 'vitest';
import { TronWeb, utils } from '../setup/TronWeb.js';

const privateKey = '01'.repeat(32);
const tronWeb = new TronWeb({ fullHost: 'http://localhost', privateKey });
const builder = tronWeb.transactionBuilder;
const receiver = 'TMVQGm1qAQYVdetCeGRRkTWYYrLXuHK2HC';
const local = { txLocal: true };

function createBlockHeader(timestamp = Date.now()) {
    return {
        ref_block_bytes: '0001',
        ref_block_hash: '0102030405060708',
        expiration: timestamp + 60_000,
        timestamp,
    };
}

function createTransfer(timestamp?: number) {
    return builder.sendTrx(receiver, 10, undefined, { blockHeader: createBlockHeader(timestamp) });
}

describe('local contract deployment', () => {
    const constructorEntry = { type: 'constructor', stateMutability: 'nonpayable' };
    const options = { abi: [constructorEntry], bytecode: '60006000f3', blockHeader: createBlockHeader() };

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('treats omitted constructor inputs like an explicit empty array', async () => {
        const tx = await builder.createSmartContract(options);
        const explicit = await builder.createSmartContract({ ...options, abi: [{ ...constructorEntry, inputs: [] }] });

        expect(tx.raw_data.contract[0].parameter.value.new_contract.bytecode).toBe(options.bytecode);
        expect(tx.raw_data_hex).toBe(explicit.raw_data_hex);
        expect(tx.txID).toBe(explicit.txID);
    });

    it('rejects arguments when inputs is omitted', async () => {
        await expect(builder.createSmartContract({ ...options, parameters: [1] })).rejects.toThrow(
            'constructor needs 0 but 1 provided'
        );
    });

    it('appends encoded arguments when the constructor declares inputs', async () => {
        const tx = await builder.createSmartContract({
            ...options,
            abi: [{ ...constructorEntry, inputs: [{ name: 'value', type: 'uint256' }] }],
            parameters: [42],
        });

        expect(tx.raw_data.contract[0].parameter.value.new_contract.bytecode).toBe(options.bytecode + '2a'.padStart(64, '0'));
    });

    it('allows Contract.new to sign and submit a deployment with omitted constructor inputs', async () => {
        const request = vi.spyOn(tronWeb.fullNode, 'request').mockResolvedValue({ result: true });
        vi.spyOn(utils, 'sleep').mockResolvedValue(undefined);

        const contract = await tronWeb.contract().new(options);

        expect(request).toHaveBeenCalledExactlyOnceWith(
            'wallet/broadcasttransaction',
            expect.objectContaining({ signature: [expect.any(String)] }),
            'post'
        );
        expect(contract.abi).toEqual(options.abi);
    });
});

describe('local transaction updates', () => {
    it('applies the same extension and UTF-8 memo when reusing alterTransaction options', async () => {
        const options = { extension: 60, data: 'memo', txLocal: true };
        const now = Date.now();
        for (const timestamp of [now, now + 1_000]) {
            const original = await createTransfer(timestamp);
            const updated = await builder.alterTransaction(original, options);

            expect(updated.raw_data.expiration).toBe(original.raw_data.expiration + 60_000);
            expect(TronWeb.toUtf8(updated.raw_data.data!)).toBe('memo');
            expect(utils.transaction.txCheck(updated)).toBe(true);
        }
        expect(options).toEqual({ extension: 60, data: 'memo', txLocal: true });
    });

    it.each([{ data: '0xabc' }, { data: 'abc', dataFormat: 'hex' }])(
        'normalizes hex memo $data with frozen options',
        async (memo) => {
            const options = Object.freeze({ ...memo, txLocal: true });
            const updated = await builder.alterTransaction(await createTransfer(), options);

            expect(updated.raw_data.data).toBe('0abc');
            expect(utils.transaction.txCheck(updated)).toBe(true);
        }
    );

    it('leaves the memo and extension unchanged when validation fails', async () => {
        const options = { data: 'memo', extension: Infinity, txLocal: true };
        const original = await createTransfer();

        await expect(builder.alterTransaction(original, options)).rejects.toThrow('Invalid extension provided');
        expect(options).toEqual({ data: 'memo', extension: Infinity, txLocal: true });
    });

    it('allows chaining memo and expiration updates on an unsigned transaction', async () => {
        const original = await createTransfer();
        const withMemo = await builder.addUpdateData(original, 'memo', 'utf8', local);
        const extended = await builder.extendExpiration(withMemo, 60, local);
        const updated = await builder.addUpdateData(extended, 'updated memo', 'utf8', local);

        expect(Object.hasOwn(withMemo, 'signature')).toBe(false);
        expect(Object.hasOwn(extended, 'signature')).toBe(false);
        expect(Object.hasOwn(updated, 'signature')).toBe(false);
        expect(TronWeb.toUtf8(extended.raw_data.data!)).toBe('memo');
        expect(TronWeb.toUtf8(updated.raw_data.data!)).toBe('updated memo');
        expect(updated.raw_data.expiration).toBe(original.raw_data.expiration + 60_000);
        expect(utils.transaction.txCheck(updated)).toBe(true);
    });

    it('accepts an unsigned transaction with a signature field set to undefined', async () => {
        const original = await createTransfer();
        const updated = await builder.extendExpiration({ ...original, signature: undefined }, 60, local);

        expect(Object.hasOwn(updated, 'signature')).toBe(false);
        expect(updated.raw_data.expiration).toBe(original.raw_data.expiration + 60_000);
    });

    it('extends expiration even when the updated expiration precedes the local clock', async () => {
        const original = await createTransfer(Date.now() - 180_000);
        const updated = await builder.extendExpiration(original, 60, local);

        expect(updated.raw_data.expiration).toBe(original.raw_data.expiration + 60_000);
        expect(utils.transaction.txCheck(updated)).toBe(true);
    });

    it('preserves signatures in newTxID and rejects updates to signed transactions', async () => {
        const signed = await tronWeb.trx.sign(await createTransfer());
        const rebuilt = await builder.newTxID(signed, local);

        expect(rebuilt.signature).toEqual(signed.signature);
        await expect(builder.extendExpiration(rebuilt, 60, local)).rejects.toThrow('signed transaction');
        await expect(builder.addUpdateData(rebuilt, 'memo', 'utf8', local)).rejects.toThrow('signed transaction');
    });
});
