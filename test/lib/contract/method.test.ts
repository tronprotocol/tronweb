import { Address } from '../../../src/types/Trx.js';
import type { TransactionWrapper } from '../../../src/types/Transaction.js';
import { assert, vi } from 'vitest';
import assertThrow from '../../helpers/assertThrow.js';
import broadcaster from '../../helpers/broadcaster.js';
import config from '../../helpers/config.js';
import waitChainData from '../../helpers/waitChainData.js';
import tronWebBuilder from '../../helpers/tronWebBuilder.js';
import { Contract, TronWeb } from '../../setup/TronWeb.js';
import contracts from '../../fixtures/contracts.js';
const testRevertContract = contracts.testRevert;
const testSetValContract = contracts.testSetVal;

it('strips simulation flags from contract method send options', async function () {
    const tronWeb = new TronWeb({ fullHost: config.FULL_NODE_API });
    tronWeb.setAddress(config.ADDRESS_BASE58);
    const contract = tronWeb.contract(testSetValContract.abi, config.ADDRESS_BASE58);
    const transaction = { txID: 'test-tx-id' } as TransactionWrapper['transaction'];
    const signed = { ...transaction, signature: ['00'] };
    const trigger = vi
        .spyOn(tronWeb.transactionBuilder, 'triggerSmartContract')
        .mockResolvedValue({ result: { result: true }, transaction });
    vi.spyOn(tronWeb.trx, 'sign').mockResolvedValue(signed);
    vi.spyOn(tronWeb.trx, 'sendRawTransaction').mockResolvedValue({
        result: true,
        txid: signed.txID,
        code: 'SUCCESS',
        message: '',
        transaction: signed,
    });

    const options = Object.freeze({ feeLimit: tronWeb.feeLimit, estimateEnergy: true, _isConstant: true });
    assert.equal(await contract.methods.set(123).send(options), transaction.txID);
    const triggerOptions = trigger.mock.calls[0][2];
    assert.notProperty(triggerOptions, 'estimateEnergy');
    assert.notProperty(triggerOptions, '_isConstant');
    assert.equal(triggerOptions?.feeLimit, options.feeLimit);
});

describe('#contract.method', function () {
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

    describe('#send()', function () {
        let testRevert: Contract;
        let testSetVal: Contract;

        beforeAll(async function () {
            const tx = await broadcaster(
                tronWeb.transactionBuilder.createSmartContract(
                    {
                        abi: testRevertContract.abi,
                        bytecode: testRevertContract.bytecode,
                    },
                    accounts.b58[0]
                ),
                accounts.pks[0]
            );
            await waitChainData('contract', tx.transaction.contract_address);
            testRevert = await tronWeb.contract().at(tx.transaction.contract_address);

            const tx2 = await broadcaster(
                tronWeb.transactionBuilder.createSmartContract(
                    {
                        abi: testSetValContract.abi,
                        bytecode: testSetValContract.bytecode,
                    },
                    accounts.b58[0]
                ),
                accounts.pks[0]
            );
            testSetVal = await tronWeb.contract().at(tx2.transaction.contract_address);
        });

        it('should set accounts[2] as the owner and check it with getOwner(1)', async function () {
            await testRevert.setOwner(accounts.b58[2]).send();
            assert.equal(await testRevert.getOwner(1).call(), accounts.hex[2]);
        });

        it('should revert if trying to set TSeFTBYCy3r2kZNYsj86G6Yz6rsmPdYdFs as the owner', async function () {
            await assertThrow(
                testRevert.setOwner('TSeFTBYCy3r2kZNYsj86G6Yz6rsmPdYdFs').send({ shouldPollResponse: true }),
                null,
                'REVERT'
            );
        });

        it('should set the val to 123', async function () {
            let result = await testSetVal.set(123).send({
                shouldPollResponse: true,
                keepTxID: true,
            });
            assert.equal(result[0].length, 64);
            assert.equal(Number(result[1]), 123);
        });
    });

    describe('#call()', function () {
        let testRevert: Contract;

        beforeAll(async function () {
            const tx = await broadcaster(
                tronWeb.transactionBuilder.createSmartContract(
                    {
                        abi: testRevertContract.abi,
                        bytecode: testRevertContract.bytecode,
                    },
                    accounts.b58[0]
                ),
                accounts.pks[0]
            );
            await waitChainData('contract', tx.transaction.contract_address);
            testRevert = await tronWeb.contract().at(tx.transaction.contract_address);
            await testRevert.setOwner(accounts.b58[2]).send();
        });

        it('should getOwner(1) and get accounts[2]', async function () {
            assert.equal(await testRevert.getOwner(1).call(), accounts.hex[2]);
        });

        it('should revert if call getOwner(2)', async function () {
            await assertThrow(testRevert.getOwner(2).call(), 'REVERT opcode executed');
        });

        it('should revert if call getOwner2()', async function () {
            await assertThrow(testRevert.getOwner2(2).call(), 'REVERT opcode executed');
        });
    });
});
