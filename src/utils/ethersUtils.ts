import { pbkdf2Sync } from 'ethereum-cryptography/pbkdf2';
import {
    sha256,
    sha512,
    recoverAddress,
    SigningKey,
    AbiCoder,
    Signature,
    Mnemonic,
    Wordlist,
    wordlists,
    HDNodeWallet as ethersHDNodeWallet,
    computeHmac,
} from 'ethers';

import type { BytesLike, SignatureLike } from 'ethers';

import { concat, id, getBytes, keccak256, toUtf8Bytes, toUtf8String } from './bytesUtils.js';
import { Interface } from './interface.js';

const splitSignature = (sigBytes: SignatureLike) => Signature.from(sigBytes);
const joinSignature = (splitSig: SignatureLike) => Signature.from(splitSig).serialized;
const arrayify = (value: BytesLike) => getBytes(value);
const FormatTypes = {
    sighash: 'sighash',
    minimal: 'minimal',
    full: 'full',
    json: 'json',
};
const isValidMnemonic = Mnemonic.isValidMnemonic;

type Pbkdf2Digest = 'sha256' | 'sha512';
type Pbkdf2Implementation = (
    password: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keylen: number,
    algo: Pbkdf2Digest
) => BytesLike;

const defaultPbkdf2: Pbkdf2Implementation = pbkdf2Sync;
let pbkdf2Implementation = defaultPbkdf2;
let pbkdf2Locked = false;

/** Derives a key synchronously using PBKDF2 with SHA-256 or SHA-512. */
function pbkdf2(password: BytesLike, salt: BytesLike, iterations: number, keylen: number, algo: Pbkdf2Digest): string {
    return concat([pbkdf2Implementation(getBytes(password, 'password'), getBytes(salt, 'salt'), iterations, keylen, algo)]);
}

pbkdf2._ = defaultPbkdf2;
pbkdf2.lock = () => {
    pbkdf2Locked = true;
};
pbkdf2.register = (implementation: Pbkdf2Implementation) => {
    if (pbkdf2Locked) {
        throw new Error('pbkdf2 is locked');
    }
    pbkdf2Implementation = implementation;
};
Object.freeze(pbkdf2);

computeHmac.register((algorithm, key, data) => {
    return computeHmac._(algorithm, getBytes(key), getBytes(data));
});

export {
    keccak256,
    sha256,
    sha512,
    pbkdf2,
    toUtf8Bytes,
    toUtf8String,
    recoverAddress,
    Signature,
    SigningKey,
    AbiCoder,
    Interface,
    FormatTypes,
    splitSignature,
    joinSignature,
    arrayify,
    ethersHDNodeWallet,
    concat,
    id,
    Mnemonic,
    Wordlist,
    wordlists,
    isValidMnemonic,
};
