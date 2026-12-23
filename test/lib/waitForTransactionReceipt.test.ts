import { afterEach, describe, expect, it, vi } from 'vitest';
import { providers, TransactionRevertedError, TronWeb, WaitForTransactionReceiptTimeoutError } from '../setup/TronWeb.js';
import type { WaitForTransactionReceiptParameters } from '../../src/types/Trx.js';

const hash = 'ab'.repeat(32);
const receipt = { id: hash, blockNumber: 100, receipt: { energy_usage_total: 42, result: 'SUCCESS' } };

function createNode(host: string) {
    const provider = new providers.HttpProvider(host);
    const request = vi.fn<(...parameters: Parameters<typeof provider.request>) => Promise<unknown>>();
    request.mockRejectedValue(new Error(`Unexpected request to ${host}`));
    provider.request = <T>(...parameters: Parameters<typeof request>) => {
        if (parameters[0] === 'wallet/getnodeinfo') {
            return Promise.resolve({ configNodeInfo: { codeVersion: '4.8.0' } } as T);
        }
        return request(...parameters) as Promise<T>;
    };
    return { provider, request };
}

function setup() {
    const full = createNode('http://full.example');
    const solidity = createNode('http://solidity.example');
    const tronWeb = new TronWeb({ fullNode: full.provider, solidityNode: solidity.provider });
    return { trx: tronWeb.trx, full: full.request, solidity: solidity.request };
}

function blockAt(number: number) {
    return { block_header: { raw_data: { number } } };
}

describe('trx.waitForTransactionReceipt', () => {
    afterEach(() => vi.useRealTimers());

    it('returns the solidified receipt using the normalized hash on the first poll', async () => {
        const { trx, full, solidity } = setup();
        solidity.mockResolvedValueOnce(receipt);

        await expect(trx.waitForTransactionReceipt({ hash: `0X${hash.toUpperCase()}` })).resolves.toBe(receipt);
        expect(solidity.mock.calls).toEqual([['walletsolidity/gettransactioninfobyid', { value: hash }, 'post']]);
        expect(full).not.toHaveBeenCalled();
    });

    it('polls at the default interval while the receipt is unavailable', async () => {
        vi.useFakeTimers();
        const { trx, solidity } = setup();
        solidity.mockResolvedValueOnce({}).mockResolvedValueOnce(null).mockResolvedValueOnce(receipt);

        const pending = trx.waitForTransactionReceipt({ hash });
        expect(solidity).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1_499);
        expect(solidity).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(solidity).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1_500);
        await expect(pending).resolves.toBe(receipt);
        expect(solidity).toHaveBeenCalledTimes(3);
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each([true, false])('counts additional confirmations on the receipt node (confirmed: %s)', async (confirmed) => {
        vi.useFakeTimers();
        const { trx, full, solidity } = setup();
        const node = confirmed ? solidity : full;
        const otherNode = confirmed ? full : solidity;
        const prefix = confirmed ? 'walletsolidity' : 'wallet';
        node.mockResolvedValueOnce(receipt).mockResolvedValueOnce(blockAt(101)).mockResolvedValueOnce(blockAt(102));

        const pending = trx.waitForTransactionReceipt({ hash, confirmed, confirmations: 3, pollingInterval: 10 });
        await vi.advanceTimersByTimeAsync(9);
        expect(node).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        await expect(pending).resolves.toBe(receipt);
        expect(node.mock.calls.map(([path]) => path)).toEqual([
            `${prefix}/gettransactioninfobyid`,
            `${prefix}/getnowblock`,
            `${prefix}/getnowblock`,
        ]);
        expect(otherNode).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each([
        { id: hash, blockNumber: 100, result: 'FAILED', resMessage: '6661696c6564' },
        { id: hash, blockNumber: 100, receipt: { result: 'OUT_OF_ENERGY' } },
    ])('keeps the failed receipt accessible with either revert option', async (failed) => {
        const { trx, solidity } = setup();
        solidity.mockResolvedValue(failed);

        await expect(trx.waitForTransactionReceipt({ hash })).resolves.toBe(failed);
        const pending = trx.waitForTransactionReceipt({ hash, throwOnRevert: true });
        await expect(pending).rejects.toBeInstanceOf(TransactionRevertedError);
        await expect(pending).rejects.toMatchObject({ hash, receipt: failed });
    });

    it('accepts a native transfer receipt with no execution result field', async () => {
        const { trx, full } = setup();
        const transferReceipt = { id: hash, blockNumber: 100, receipt: { net_usage: 267 } };
        full.mockResolvedValueOnce(transferReceipt);

        await expect(trx.waitForTransactionReceipt({ hash, confirmed: false, throwOnRevert: true })).resolves.toBe(
            transferReceipt
        );
    });

    it('retries rate limits, server errors, and recoverable connection errors from the provider', async () => {
        vi.useFakeTimers();
        const { trx, solidity } = setup();
        solidity
            .mockRejectedValueOnce(Object.assign(new Error('Rate limited'), { status: 429 }))
            .mockRejectedValueOnce(Object.assign(new Error('Service unavailable'), { response: { status: 503 } }))
            .mockRejectedValueOnce(Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' }))
            .mockRejectedValueOnce(Object.assign(new Error('Request failed'), { cause: { code: 'ETIMEDOUT' } }))
            .mockResolvedValueOnce(receipt);

        const pending = trx.waitForTransactionReceipt({ hash, pollingInterval: 10 });
        await vi.advanceTimersByTimeAsync(40);
        await expect(pending).resolves.toBe(receipt);
        expect(solidity).toHaveBeenCalledTimes(5);
    });

    it.each([
        Object.assign(new Error('Unauthorized'), { status: 401 }),
        Object.assign(new Error('Forbidden'), { response: { status: 403 }, code: 'ERR_NETWORK' }),
        Object.assign(new Error('Request cancelled'), { code: 'ERR_CANCELED', cause: { code: 'ECONNRESET' } }),
        new TypeError('Unexpected provider error'),
    ])('propagates %s without polling again', async (error) => {
        const { trx, solidity } = setup();
        solidity.mockRejectedValueOnce(error);

        await expect(trx.waitForTransactionReceipt({ hash })).rejects.toBe(error);
        expect(solidity).toHaveBeenCalledTimes(1);
    });

    it.each([
        [{ ...receipt, id: 'cd'.repeat(32) }, /did not return a receipt/],
        [{ ...receipt, blockNumber: 0 }, /Invalid block number/],
        [{ ...receipt, blockNumber: '100' }, /Invalid block number/],
    ])('rejects a malformed or unrelated receipt', async (response, message) => {
        const { trx, solidity } = setup();
        solidity.mockResolvedValueOnce(response);

        await expect(trx.waitForTransactionReceipt({ hash })).rejects.toThrow(message);
        expect(solidity).toHaveBeenCalledTimes(1);
    });

    it('rejects a confirmation head with no block number', async () => {
        const { trx, solidity } = setup();
        solidity.mockResolvedValueOnce(receipt).mockResolvedValueOnce({});

        await expect(trx.waitForTransactionReceipt({ hash, confirmations: 2 })).rejects.toThrow(/Invalid block number/);
    });

    it.each([
        { hash: 'invalid' },
        { confirmations: 0 },
        { confirmations: 1.5 },
        { timeout: Number.NaN },
        { pollingInterval: -1 },
        { confirmed: 'false' },
        { throwOnRevert: 1 },
    ])('rejects invalid parameters before querying', async (parameters) => {
        const { trx, full, solidity } = setup();

        await expect(
            trx.waitForTransactionReceipt({ hash, ...parameters } as WaitForTransactionReceiptParameters)
        ).rejects.toThrow();
        expect(full).not.toHaveBeenCalled();
        expect(solidity).not.toHaveBeenCalled();
    });

    it('times out at the default deadline even during a request and ignores a late response', async () => {
        vi.useFakeTimers();
        const { trx, solidity } = setup();
        let respond!: (response: unknown) => void;
        solidity.mockImplementationOnce(() => new Promise((resolve) => (respond = resolve)));
        const pending = trx.waitForTransactionReceipt({ hash, confirmations: 2 });
        const assertion = expect(pending).rejects.toBeInstanceOf(WaitForTransactionReceiptTimeoutError);

        await vi.advanceTimersByTimeAsync(89_999);
        expect(solidity).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        await assertion;
        await expect(pending).rejects.toMatchObject({ hash });
        respond(receipt);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(solidity).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('clears a pending poll when the deadline passes', async () => {
        vi.useFakeTimers();
        const { trx, solidity } = setup();
        solidity.mockResolvedValueOnce({});

        const pending = trx.waitForTransactionReceipt({ hash, timeout: 20, pollingInterval: 100 });
        const assertion = expect(pending).rejects.toBeInstanceOf(WaitForTransactionReceiptTimeoutError);
        await vi.advanceTimersByTimeAsync(20);
        await assertion;
        expect(vi.getTimerCount()).toBe(0);
        expect(solidity).toHaveBeenCalledTimes(1);
    });
});
