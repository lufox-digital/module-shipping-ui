/**
 * Unit tests for the packaging popup's item combination rules.
 *
 * Run: node --test Test/Js/*.test.js
 *
 * The module under test is a RequireJS (AMD) module. The tests load it with a
 * minimal define() and pass stubs for its dependencies, then drive it through
 * its public apply() method.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULE_FILE = path.join(
    __dirname,
    '../../view/adminhtml/web/js/packaging/model/item-combination-rules.js'
);
const NUMBER_INPUT_FILE = path.join(__dirname, '../../view/base/web/js/model/number-input.js');

/** The number input model the module uses, loaded from its source. */
let numberInputFactory;
vm.runInNewContext(fs.readFileSync(NUMBER_INPUT_FILE, 'utf8'), {define: (deps, fn) => { numberInputFactory = fn; }});
const numberInput = numberInputFactory();

/** The parts of underscore the module uses. */
const underscore = {
    each: (list, fn) => {
        if (Array.isArray(list)) {
            list.forEach(fn);
        } else if (list) {
            Object.keys(list).forEach((key) => fn(list[key], key));
        }
    },
    contains: (list, value) => list.includes(value),
    includes: (list, value) => list.includes(value)
};

/**
 * Load the module with the given item selections and return a function
 * that applies one "add" rule and reports the value written to the target input.
 *
 * @param {Object<string, Object>} items  Item selections keyed by item id.
 */
function loadWithItems(items) {
    const selections = {
        getCurrentItems: () => () => items,
        getShippingOptionValue: () => undefined
    };
    const shippingSettings = {get: () => () => ({carriers: [{item_options: []}]})};
    const written = {};
    const registry = {
        get: (query, callback) => callback({
            section: 'package_1',
            value: (value) => {
                written[query.shippingOptionCode + '.' + query.inputCode] = value;
            }
        })
    };

    let factory;
    const define = (deps, fn) => {
        factory = fn;
    };
    vm.runInNewContext(fs.readFileSync(MODULE_FILE, 'utf8'), {define, console});
    const rules = factory(underscore, selections, shippingSettings, registry, numberInput);

    return (sourceInput, precision) => {
        rules.apply([{
            code: 'packageDetails',
            inputs: [{
                code: 'target',
                item_combination_rule: {
                    action: 'add',
                    source_item_input_code: sourceInput,
                    additional_source_input_codes: [],
                    precision: precision
                }
            }]
        }]);

        return written['packageDetails.target'];
    };
}

function item(qty, weight, customsValue) {
    return {
        itemDetails: {qty: qty, weight: weight},
        itemCustoms: {customsValue: customsValue, postalChargesShare: customsValue}
    };
}

test('package weight is not rounded below the sum of three-decimal item weights', () => {
    const apply = loadWithItems({11: item(4, 0.101, 1)});

    assert.equal(Number(apply('itemDetails.weight')), 0.404);
});

test('package weight sums several items with three-decimal weights', () => {
    const apply = loadWithItems({11: item(2, 0.255, 1), 12: item(1, 0.333, 1)});

    assert.equal(Number(apply('itemDetails.weight')), 0.843);
});

test('package customs value keeps the cent amount of the summed items', () => {
    const apply = loadWithItems({11: item(3, 1, 9.99)});

    assert.equal(Number(apply('itemCustoms.customsValue')), 29.97);
});

test('floating point noise does not leak into the summed value', () => {
    const apply = loadWithItems({11: item(1, 0.1, 1), 12: item(1, 0.2, 1)});

    assert.equal(apply('itemDetails.weight'), '0.3');
});

test('items without quantity are not added', () => {
    const apply = loadWithItems({11: item(0, 5, 1), 12: item(1, 0.101, 1)});

    assert.equal(Number(apply('itemDetails.weight')), 0.101);
});

test('package customs value with precision 2 is shown in cents', () => {
    const apply = loadWithItems({11: item(1, 1, 6.6666666666667)});

    assert.equal(apply('itemCustoms.customsValue', 2), '6.67');
});

test('whole amounts with precision 2 keep two decimals', () => {
    const apply = loadWithItems({11: item(2, 1, 10)});

    assert.equal(apply('itemCustoms.customsValue', 2), '20.00');
});

test('postal charges shares with precision 2 sum to cents', () => {
    const apply = loadWithItems({11: item(1, 1, 0.5544), 12: item(2, 1, 0.5544)});

    assert.equal(apply('itemCustoms.postalChargesShare', 2), '1.66');
});

test('weights typed with a comma are summed', () => {
    const apply = loadWithItems({11: item('2', '0,255', 1), 12: item('1', '0,333', 1)});

    assert.equal(Number(apply('itemDetails.weight')), 0.843);
});

test('a value that cannot be read does not turn the sum into NaN', () => {
    const apply = loadWithItems({11: item(1, 'abc', 1), 12: item(1, '0.101', 1)});

    assert.equal(apply('itemDetails.weight'), '0.101');
});
