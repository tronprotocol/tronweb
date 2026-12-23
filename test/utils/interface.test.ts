import { describe, expect, it } from 'vitest';
import { utils } from '../setup/TronWeb.js';

const { Interface } = utils.ethersUtils;

describe('TronWeb.utils.ethersUtils.Interface.format', () => {
    const abi = [
        'function store(tuple(uint256 value) item) returns (tuple(bool ok) result)',
        'event Stored(uint256 indexed id, tuple(uint256 value) item)',
    ];
    const original = new Interface(abi);

    it('writes tuple components once in full and minimal ABIs', () => {
        expect(original.format()).toEqual(abi);
        expect(original.format(true)).toEqual([
            'function store(tuple(uint256)) returns (tuple(bool))',
            'event Stored(uint256 indexed,tuple(uint256))',
        ]);
    });

    it.each([false, true])('preserves function and event encoding after reloading (minimal=%s)', (minimal) => {
        const reloaded = new Interface(original.format(minimal));

        expect(reloaded.getFunction('store')?.format()).toBe('store((uint256))');
        expect(reloaded.getEvent('Stored')?.format()).toBe('Stored(uint256,(uint256))');
        expect(reloaded.encodeFunctionData('store', [[42]])).toBe(original.encodeFunctionData('store', [[42]]));
        expect(reloaded.encodeEventLog('Stored', [1, [42]])).toEqual(original.encodeEventLog('Stored', [1, [42]]));
    });

    it('formats nested tuple arrays parsed from parenthesized types', () => {
        const iface = new Interface(['function batch(((uint256 value, bool ok)[] items)[2] groups)']);
        expect(iface.format()).toEqual(['function batch(tuple(tuple(uint256 value, bool ok)[] items)[2] groups)']);
        expect(iface.format(true)).toEqual(['function batch(tuple(tuple(uint256,bool)[])[2])']);
    });

    it.each([false, true])('preserves nonpayable constructor arguments after reloading (minimal=%s)', (minimal) => {
        const contract = new Interface(['constructor(uint256 supply, string name)']);
        const reloaded = new Interface(contract.format(minimal));

        expect(reloaded.encodeDeploy([42, 'Token'])).toBe(contract.encodeDeploy([42, 'Token']));
        expect(reloaded.deploy.payable).toBe(false);
        expect(reloaded.format()).toEqual([
            minimal ? 'constructor(uint256, string) nonpayable' : 'constructor(uint256 supply, string name) nonpayable',
        ]);
    });

    it.each(['nonpayable', 'payable'])('parses an explicit %s constructor with a gas limit', (mutability) => {
        const iface = new Interface([`constructor() ${mutability} @500000`]);

        expect(iface.deploy.payable).toBe(mutability === 'payable');
        expect(iface.deploy.gas).toBe(500000n);
    });

    it('still accepts nonpayable as a parameter name', () => {
        const iface = new Interface(['constructor(uint256 nonpayable) nonpayable']);
        expect(iface.deploy.inputs[0].name).toBe('nonpayable');
    });
});
