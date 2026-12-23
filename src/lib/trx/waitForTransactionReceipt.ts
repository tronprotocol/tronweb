import type { TransactionInfo, WaitForTransactionReceiptParameters } from '../../types/Trx.js';
import type { Trx } from './trx.js';

export class WaitForTransactionReceiptTimeoutError extends Error {
    constructor(readonly hash: string) {
        super(`Timed out waiting for the receipt of transaction ${hash}`);
        this.name = 'WaitForTransactionReceiptTimeoutError';
    }
}

export class TransactionRevertedError extends Error {
    constructor(
        readonly hash: string,
        readonly receipt: TransactionInfo
    ) {
        super(`Transaction ${hash} failed during execution`);
        this.name = 'TransactionRevertedError';
    }
}

type HttpErrorDetails = {
    status?: unknown;
    response?: { status?: unknown };
    code?: unknown;
    cause?: { code?: unknown };
};

const retryableNetworkErrors = new Set([
    'ECONNABORTED',
    'ECONNREFUSED',
    'ECONNRESET',
    'EAI_AGAIN',
    'EHOSTUNREACH',
    'ENETDOWN',
    'ENETUNREACH',
    'EPIPE',
    'ETIMEDOUT',
    'ERR_NETWORK',
]);

function isRetryableRequestError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false;

    const details = error as HttpErrorDetails;
    const httpStatus = details.response?.status ?? details.status;
    if (httpStatus !== undefined) {
        return typeof httpStatus === 'number' && (httpStatus === 429 || (httpStatus >= 500 && httpStatus < 600));
    }

    const networkCode = details.code ?? details.cause?.code;
    return typeof networkCode === 'string' && retryableNetworkErrors.has(networkCode);
}

function normalizeHash(hash: string): string {
    return hash.replace(/^0x/i, '').toLowerCase();
}

function isEmptyReceipt(receipt: unknown): boolean {
    return receipt == null || (typeof receipt === 'object' && !Array.isArray(receipt) && Object.keys(receipt).length === 0);
}

function isBlockNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

// JavaScript timers clamp delays above the signed 32-bit range to a short delay.
// Schedule in chunks so a long interval or timeout still honors the caller's value.
function schedule(callback: () => void, delay: number): () => void {
    const maxDelay = 2_147_483_647;
    const started = Date.now();
    const tick = () => {
        const remaining = delay - (Date.now() - started);
        if (remaining <= 0) callback();
        else timer = setTimeout(tick, Math.min(remaining, maxDelay));
    };
    let timer = setTimeout(tick, Math.min(delay, maxDelay));
    return () => clearTimeout(timer);
}

export async function waitForTransactionReceipt(
    trx: Trx,
    {
        hash,
        confirmed = true,
        confirmations = 1,
        timeout = 90_000,
        pollingInterval = 1_500,
        throwOnRevert = false,
    }: WaitForTransactionReceiptParameters
): Promise<TransactionInfo> {
    const txID = typeof hash === 'string' ? normalizeHash(hash) : '';
    if (!/^[\da-f]{64}$/.test(txID)) throw new TypeError('Invalid transaction hash provided');
    if (typeof confirmed !== 'boolean') throw new TypeError('confirmed must be a boolean');
    if (typeof throwOnRevert !== 'boolean') throw new TypeError('throwOnRevert must be a boolean');
    if (!Number.isSafeInteger(confirmations) || confirmations < 1) {
        throw new RangeError('confirmations must be a positive safe integer');
    }
    if (!Number.isFinite(timeout) || timeout < 0) throw new RangeError('timeout must be finite and non-negative');
    if (!Number.isFinite(pollingInterval) || pollingInterval < 0) {
        throw new RangeError('pollingInterval must be finite and non-negative');
    }

    const getReceipt = () => (confirmed ? trx.getTransactionInfo(txID) : trx.getUnconfirmedTransactionInfo(txID));
    const getBlock = () => (confirmed ? trx.getConfirmedCurrentBlock() : trx.getCurrentBlock());
    const started = Date.now();
    const timeoutError = new WaitForTransactionReceiptTimeoutError(hash);
    let stopped = false;
    let cancelSleep: (() => void) | undefined;
    let cancelDeadline: (() => void) | undefined;

    function checkDeadline() {
        if (stopped || Date.now() - started > timeout) throw timeoutError;
    }

    async function sleep() {
        await new Promise<void>((resolve) => {
            const cancel = schedule(resolve, pollingInterval);
            cancelSleep = () => {
                cancel();
                resolve();
            };
        });
        cancelSleep = undefined;
    }

    async function query<T>(request: () => Promise<T>): Promise<T> {
        while (true) {
            checkDeadline();
            try {
                const result = await request();
                checkDeadline();
                return result;
            } catch (error) {
                checkDeadline();
                if (!isRetryableRequestError(error)) throw error;
                await sleep();
            }
        }
    }

    async function poll(): Promise<TransactionInfo> {
        let receipt = await query(getReceipt);
        while (isEmptyReceipt(receipt)) {
            await sleep();
            receipt = await query(getReceipt);
        }
        if (typeof receipt.id !== 'string' || normalizeHash(receipt.id) !== txID) {
            throw new Error(`The node did not return a receipt for transaction ${hash}`);
        }
        const receiptBlock = receipt.blockNumber;
        if (!isBlockNumber(receiptBlock)) throw new Error(`Invalid block number in the receipt for transaction ${hash}`);

        if (confirmations > 1) {
            // Count from the original receipt block using the head of the same node.
            while (true) {
                const block = await query(getBlock);
                const head = block?.block_header?.raw_data?.number;
                if (!isBlockNumber(head)) throw new Error('Invalid block number returned by the node');
                if (head - receiptBlock + 1 >= confirmations) break;
                await sleep();
            }
        }

        const result = receipt.receipt?.result;
        const reverted = result ? result !== 'SUCCESS' : receipt.result === 'FAILED';
        if (throwOnRevert && reverted) throw new TransactionRevertedError(hash, receipt);
        return receipt;
    }

    const deadline = new Promise<never>((_, reject) => {
        cancelDeadline = schedule(() => reject(timeoutError), timeout);
    });
    try {
        return await Promise.race([poll(), deadline]);
    } finally {
        stopped = true;
        cancelDeadline?.();
        cancelSleep?.();
    }
}
