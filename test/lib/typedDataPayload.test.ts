import { describe, expect, it } from 'vitest';
import { TronWeb, Trx, utils } from '../setup/TronWeb.js';
import type { TypedDataPayload } from '../../src/index.js';

const { hashTypedData, signTypedData, verifyTypedData } = utils.typedData;
const privateKey = '01'.repeat(32);
const otherKey = '02'.repeat(32);
const address = TronWeb.address.fromPrivateKey(privateKey) as string;
const otherAddress = TronWeb.address.fromPrivateKey(otherKey) as string;
const tronWeb = new TronWeb({ fullHost: 'http://localhost', privateKey });

// https://eips.ethereum.org/EIPS/eip-712#example
const domain = {
    name: 'Ether Mail',
    version: '1',
    chainId: 1,
    verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC',
};
const types = {
    Person: [
        { name: 'name', type: 'string' },
        { name: 'wallet', type: 'address' },
    ],
    Mail: [
        { name: 'from', type: 'Person' },
        { name: 'to', type: 'Person' },
        { name: 'contents', type: 'string' },
    ],
};
const message = {
    from: { name: 'Cow', wallet: '0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826' },
    to: { name: 'Bob', wallet: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB' },
    contents: 'Hello, Bob!',
};
const mail: TypedDataPayload = { domain, types, primaryType: 'Mail', message };

describe('TIP-712 object arguments', () => {
    it('accepts a serialized getPayload result and verifies the EIP-712 example signature', () => {
        const payload: TypedDataPayload = JSON.parse(JSON.stringify(utils._TypedDataEncoder.getPayload(domain, types, message)));
        const digest = '0xbe609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2';
        const signature =
            '0x4355c47d63924e8a72e509b65029052eb6c299d53a04e167c5775fd466751c9d07299936d304c153f6443dfa05f40ff007d72911b6f72307f996231605b915621c';

        expect(hashTypedData(payload)).toBe(digest);
        expect(hashTypedData(mail)).toBe(digest);
        expect(verifyTypedData({ ...payload, signature })).toBe(message.from.wallet);
        expect(Trx.verifyTypedData({ ...payload, signature, address: `41${message.from.wallet.slice(2)}` })).toBe(true);
    });

    it('produces the legacy signature and cross-verifies both call forms with default and explicit accounts', () => {
        const legacy = tronWeb.trx.signTypedData(domain, types, message);
        const signature = tronWeb.trx.signTypedData(mail);
        expect(signature).toBe(legacy);
        expect(signTypedData({ ...mail, privateKey })).toBe(legacy);
        expect(Trx.signTypedData({ ...mail, privateKey })).toBe(legacy);
        expect(tronWeb.trx._signTypedData(domain, types, message, privateKey)).toBe(legacy);
        expect(tronWeb.trx.verifyTypedData({ ...mail, signature: legacy })).toBe(true);
        expect(tronWeb.trx.verifyTypedData(domain, types, message, signature)).toBe(true);

        const otherSignature = tronWeb.trx.signTypedData({ ...mail, privateKey: otherKey });
        expect(otherSignature).toBe(Trx.signTypedData(domain, types, message, otherKey));
        expect(tronWeb.trx.verifyTypedData({ ...mail, signature: otherSignature, address: otherAddress })).toBe(true);
        expect(() => tronWeb.trx.verifyTypedData({ ...mail, signature: otherSignature })).toThrow('Signature does not match');
    });

    it('uses the selected root even when there are other roots or the selected type is nested', () => {
        const allTypes = { ...types, Quote: types.Person, Book: [{ name: 'mail', type: 'Mail' }] };
        const payload = { types: allTypes, primaryType: 'Person', message: message.from };
        const signature = signTypedData({ ...payload, privateKey });
        const quote = { ...payload, primaryType: 'Quote' };

        expect(hashTypedData(payload)).toBe(hashTypedData({}, { Person: types.Person }, message.from));
        expect(hashTypedData(quote)).not.toBe(hashTypedData(payload));
        expect(Trx.verifyTypedData({ ...payload, signature, address })).toBe(true);
        expect(Trx.verifyTypedData({ ...quote, signature, address })).toBe(false);
        expect(() => hashTypedData({}, allTypes, message.from)).toThrow(/ambiguous primary types/);
    });

    it('retains nested arrays, TRON address encodings and large trcToken values', () => {
        const arrayTypes = {
            Asset: [
                { name: 'id', type: 'trcToken' },
                { name: 'owner', type: 'address' },
            ],
            Batch: [{ name: 'assets', type: 'Asset[1][]' }],
        };
        const largeId = 9007199254740993n;
        const value = { assets: [[{ id: largeId, owner: address }]] };
        const payload = utils._TypedDataEncoder.getPayload({}, arrayTypes, value);

        expect(payload.message.assets[0][0]).toEqual({ id: largeId.toString(), owner: TronWeb.address.toHex(address) });
        expect(hashTypedData(payload)).toBe(hashTypedData({}, arrayTypes, value));
        expect(() => hashTypedData({ ...payload, message: { assets: [[]] } })).toThrow('array length mismatch');
    });

    it('uses the field order of an explicit domain and validates its values', () => {
        const fields = [
            { name: 'version', type: 'string' },
            { name: 'name', type: 'string' },
        ];
        const { name, version } = domain;
        const payload = { ...mail, domain: { name, version }, types: { ...types, EIP712Domain: fields } };
        const domainHash = utils._TypedDataEncoder.hashStruct('EIP712Domain', { EIP712Domain: fields }, payload.domain);
        const messageHash = utils._TypedDataEncoder.hashStruct('Mail', types, message);
        const digest = utils.ethersUtils.keccak256(`0x1901${domainHash.slice(2)}${messageHash.slice(2)}`);

        expect(hashTypedData(payload)).toBe(digest);
        expect(hashTypedData(payload)).not.toBe(hashTypedData(payload.domain, types, message));
        expect(() => hashTypedData({ ...payload, domain: { name } })).toThrow('missing domain field');
        expect(() => hashTypedData({ ...payload, domain })).toThrow('undeclared domain field');
    });

    it('rejects undeclared roots, missing dependencies and cycles', () => {
        expect(() => hashTypedData({ ...mail, primaryType: 'Unknown' })).toThrow('primary type must be a declared struct');
        expect(() => hashTypedData({ ...mail, types: { Mail: types.Mail } })).toThrow('unknown type "Person"');
        expect(() => hashTypedData({ types: { Loop: [{ name: 'next', type: 'Loop[]' }] }, primaryType: 'Loop' })).toThrow(
            'circular type reference'
        );
    });

    it('uses a single read of each declared message field and supports omitted empty data', () => {
        const payload = { types: { Empty: [] }, primaryType: 'Empty' } as const;
        expect(hashTypedData(payload)).toBe(hashTypedData({}, { Empty: [] }, {}));

        let reads = 0;
        const signature = tronWeb.trx.signTypedData({
            ...mail,
            message: {
                ...message,
                get contents() {
                    reads += 1;
                    return message.contents;
                },
                get unrelated() {
                    throw new Error('unrelated message fields must not be read');
                },
            },
        });
        expect(reads).toBe(1);
        expect(signature).toBe(tronWeb.trx.signTypedData(mail));
    });
});
