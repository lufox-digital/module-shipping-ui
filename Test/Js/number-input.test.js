/**
 * Unit tests for reading numbers typed into the packaging popup and their validation rules.
 *
 * Run: node --test Test/Js/*.test.js
 *
 * The cases match Netresearch\ShippingCore\Test\Integration\TestCase\Model\Util\NumberInputParserTest,
 * because the server reads the submitted values the same way.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const NUMBER_INPUT_FILE = path.join(__dirname, '../../view/base/web/js/model/number-input.js');
const VALIDATOR_MIXIN_FILE = path.join(__dirname, '../../view/base/web/js/mixin/validator.js');

/**
 * Load an AMD module by running its define() with the given dependencies.
 */
function loadAmd(file, dependencies) {
    let factory;
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), {define: (deps, fn) => { factory = fn; }, console});

    return factory(...dependencies);
}

const numberInput = loadAmd(NUMBER_INPUT_FILE, []);

/** The rules the validator mixin adds, by name. */
const rules = {};
loadAmd(VALIDATOR_MIXIN_FILE, [
    {find: (list, fn) => list.find(fn)},
    (text) => text,
    {isEmptyNoTrim: (value) => value === '' || value === null || value === undefined, parseNumber: Number},
    numberInput
])({addRule: (name, fn) => { rules[name] = fn; }});

const valid = [
    ['4.35', 2, 4.35],
    ['4,35', 2, 4.35],
    ['12', 2, 12],
    [' 7.5 ', 2, 7.5],
    ['0', 2, 0],
    ['1.234,56', 2, 1234.56],
    ['1,234.56', 2, 1234.56],
    ['0.404', 4, 0.404],
    ['0,404', 4, 0.404],
    ['1.234.567,89', 2, 1234567.89],
    ['1,234', 4, 1.234],
    ['0.100000', 4, 0.1],
    ['4,350', 2, 4.35]
];

const invalid = [
    ['abc', 2],
    ['12abc', 2],
    ['-3', 2],
    ['+4', 2],
    ['1e3', 2],
    ['', 2],
    ['  ', 2],
    ['4.355', 2],
    ['1.234,567', 2],
    ['1.234.567', 2],
    ['1,234', 2],
    ['1,23.45', 2],
    ['4,', 2],
    [',5', 2]
];

for (const [input, maxDecimals, expected] of valid) {
    test(`"${input}" with ${maxDecimals} decimals reads as ${expected}`, () => {
        assert.equal(numberInput.isValid(input, maxDecimals), true);
        assert.equal(numberInput.parse(input), expected);
    });
}

for (const [input, maxDecimals] of invalid) {
    test(`"${input}" with ${maxDecimals} decimals is rejected`, () => {
        assert.equal(numberInput.isValid(input, maxDecimals), false);
    });
}

test('unreadable input reads as NaN', () => {
    assert.ok(Number.isNaN(numberInput.parse('abc')));
    assert.ok(Number.isNaN(numberInput.parse('1.234.567')));
});

test('normalized values keep the typed digits with a dot', () => {
    assert.equal(numberInput.normalize('1.30'), '1.30');
    assert.equal(numberInput.normalize('0,404'), '0.404');
    assert.equal(numberInput.normalize('1.234,50'), '1234.50');
});

test('numbers that are no strings are read, too', () => {
    assert.equal(numberInput.parse(6.67), 6.67);
    assert.equal(numberInput.isValid(20, 2), true);
});

test('decimal rule accepts a comma and limits the decimals', () => {
    assert.equal(rules['nrshipping-validate-decimal']('4,35', '2'), true);
    assert.equal(rules['nrshipping-validate-decimal']('4,355', '2'), false);
    assert.equal(rules['nrshipping-validate-decimal']('abc', '2'), false);
    assert.equal(rules['nrshipping-validate-decimal']('', '2'), true);
});

test('greater than zero rule accepts a comma', () => {
    assert.equal(rules['nrshipping-validate-greater-than-zero']('0,5'), true);
    assert.equal(rules['nrshipping-validate-greater-than-zero']('0'), false);
    assert.equal(rules['nrshipping-validate-greater-than-zero']('abc'), false);
    assert.equal(rules['nrshipping-validate-greater-than-zero'](''), true);
});

test('max rule compares the read number', () => {
    assert.equal(rules['nrshipping-validate-max']('100.000,00', '100000'), true);
    assert.equal(rules['nrshipping-validate-max']('100000,01', '100000'), false);
    assert.equal(rules['nrshipping-validate-max']('', '100000'), true);
});

test('toNumber reads typed numbers and counts unreadable input as 0', () => {
    assert.equal(numberInput.toNumber('1,5'), 1.5);
    assert.equal(numberInput.toNumber(2), 2);
    assert.equal(numberInput.toNumber('abc'), 0);
    assert.equal(numberInput.toNumber(undefined), 0);
});

test('packed quantities typed with a comma reduce the unpacked quantity', () => {
    let factory;
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '../../view/adminhtml/web/js/packaging/action/get-unpacked-items.js'), 'utf8'),
        {define: (deps, fn) => { factory = fn; }}
    );
    const shipmentData = {getItems: () => ({each: (fn) => [{id: 11, qty: 3}].forEach(fn)})};
    const getUnpackedItems = factory({extend: Object.assign}, shipmentData, numberInput);

    const available = getUnpackedItems([
        {packageId: 1, items: {11: {itemDetails: {qty: '1,5'}}}},
        {packageId: 2, items: {11: {itemDetails: {qty: '0,5'}}}}
    ]);

    assert.equal(available[0].qty, 1);
    assert.equal(available[0].qtyToShip, 3);
});
