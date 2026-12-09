import { describe, expect, it, vi } from 'vitest';
import { TronWeb } from '../setup/TronWeb.js';

async function setup() {
    const tronWeb = new TronWeb({ fullHost: 'http://localhost', privateKey: '01'.repeat(32) });
    const request = vi.spyOn(tronWeb.fullNode, 'request');
    const timestamp = Date.now();
    const transaction = await tronWeb.transactionBuilder.sendTrx('TMVQGm1qAQYVdetCeGRRkTWYYrLXuHK2HC', 10, undefined, {
        blockHeader: {
            ref_block_bytes: '0001',
            ref_block_hash: '0102030405060708',
            timestamp,
            expiration: timestamp + 60_000,
        },
    });
    const signed = await tronWeb.trx.sign(transaction);
    return { trx: tronWeb.trx, request, signed };
}

describe('trx.sendRawTransaction', () => {
    it('rejects missing, empty and multiple contract entries before sending', async () => {
        const { trx, request, signed } = await setup();
        for (const contract of [undefined, [], [null], [...signed.raw_data.contract, ...signed.raw_data.contract]]) {
            const invalid = { ...signed, raw_data: { ...signed.raw_data, contract } } as typeof signed;
            await expect(trx.sendRawTransaction(invalid)).rejects.toThrow('Transaction must contain exactly one contract');
        }
        expect(request).not.toHaveBeenCalled();
    });

    it('rejects transactions with auths before sending', async () => {
        const { trx, request, signed } = await setup();
        const auth = { permission_name: '01' };
        for (const auths of [[auth], auth]) {
            const invalid = { ...signed, raw_data: { ...signed.raw_data, auths } };
            await expect(trx.sendRawTransaction(invalid)).rejects.toThrow('Transaction auths are not supported.');
        }
        expect(request).not.toHaveBeenCalled();
    });

    it.each([{ auths: undefined }, { auths: null }, { auths: [] }])(
        'broadcasts one contract with auths $auths',
        async ({ auths }) => {
            const { trx, request, signed } = await setup();
            const transaction = { ...signed, raw_data: { ...signed.raw_data, auths } };
            request.mockResolvedValue({ result: true });
            await expect(trx.broadcast(transaction)).resolves.toEqual({ result: true, transaction });
            expect(request).toHaveBeenCalledExactlyOnceWith('wallet/broadcasttransaction', transaction, 'post');
        }
    );

    it('sends the same transaction data it validated', async () => {
        const { trx, request, signed } = await setup();
        const readAuths = vi
            .fn()
            .mockReturnValueOnce([])
            .mockReturnValue([{ permission_name: '01' }]);
        const transaction = {
            ...signed,
            raw_data: {
                ...signed.raw_data,
                get auths() {
                    return readAuths();
                },
            },
        };
        request.mockResolvedValue({ result: true });
        await trx.sendRawTransaction(transaction);
        expect(readAuths).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledExactlyOnceWith(
            'wallet/broadcasttransaction',
            { ...signed, raw_data: { ...signed.raw_data, auths: [] } },
            'post'
        );
    });
});
