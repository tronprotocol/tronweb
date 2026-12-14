import { describe, expect, it } from 'vitest';
import { TronWeb, utils } from '../setup/TronWeb.js';

const privateKey = '01'.repeat(32);
const tronWeb = new TronWeb({ fullHost: 'http://localhost', privateKey });
const builder = tronWeb.transactionBuilder;
const receiver = 'TMVQGm1qAQYVdetCeGRRkTWYYrLXuHK2HC';
const local = { txLocal: true };

function createTransfer(timestamp = Date.now()) {
    return builder.sendTrx(receiver, 10, undefined, {
        blockHeader: {
            ref_block_bytes: '0001',
            ref_block_hash: '0102030405060708',
            expiration: timestamp + 60_000,
            timestamp,
        },
    });
}

describe('local transaction updates', () => {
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
