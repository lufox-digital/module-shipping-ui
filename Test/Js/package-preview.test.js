/**
 * Unit tests for the packaging popup's server preview of package values.
 *
 * Run: node --test Test/Js/*.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MODULE_FILE = path.join(__dirname, '../../view/adminhtml/web/js/packaging/model/package-preview.js');

const underscore = {
    each: (list, fn) => {
        if (Array.isArray(list)) {
            list.forEach(fn);
        } else if (list) {
            Object.keys(list).forEach((key) => fn(list[key], key));
        }
    },
    find: (list, fn) => list.find(fn),
    isEmpty: (value) => value === undefined || value === null || Object.keys(value).length === 0
};

const FEES = 'packageCustoms.customsFees';
const FLAG = 'packageCustoms.postalChargesEdited';

/**
 * Load the module against a popup with the given packages, package 1 being the one shown.
 *
 * @param {Object[]} packages Selections as selections.getAll() returns them.
 */
function loadPopup(packages, editedFlags) {
    const requests = [];
    const inputValues = {};
    const selections = {
        getAll: () => packages,
        addSelection: (section, optionCode, inputCode, itemId, value) => {
            const shown = packages.find((selection) => selection.packageId === 1);
            shown.package[optionCode] = shown.package[optionCode] || {};
            shown.package[optionCode][inputCode] = value;
        }
    };
    const storage = {
        post: (url, body) => {
            const request = {url, body: JSON.parse(body.data), callbacks: []};
            requests.push(request);
            return {done: (callback) => { request.callbacks.push(callback); }};
        }
    };
    const registry = {
        get: (query, callback) => callback({
            value: (value) => { inputValues[query.shippingOptionCode + '.' + query.inputCode] = value; }
        })
    };
    const ko = {
        observableArray: (initial) => {
            let value = initial;
            return (newValue) => {
                if (newValue !== undefined) {
                    value = newValue;
                }
                return value;
            };
        }
    };

    let factory;
    vm.runInNewContext(fs.readFileSync(MODULE_FILE, 'utf8'), {define: (deps, fn) => { factory = fn; }, setTimeout, clearTimeout});
    const preview = factory(underscore, storage, selections, {currentPackage: () => 1}, registry, ko);
    preview.init('https://shop.test/preview', editedFlags);

    const respond = (request, response) => request.callbacks.forEach((callback) => callback(response));

    return {preview, requests, inputValues, respond};
}

function packageWithFees(packageId, fees, edited) {
    return {packageId, items: {}, package: {packageCustoms: {customsFees: fees, postalChargesEdited: edited || 'auto'}}};
}

function response(values) {
    return {values, editedFlags: {[FEES]: FLAG}, messages: []};
}

test('sends all packages like the submit does', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '5.00', '')];
    const {preview, requests} = loadPopup(packages);

    preview.sendNow();

    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].body.packages, packages);
});

test('writes the values into a package that is not shown', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '5.00', '')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], response({1: {[FEES]: '4.35'}, 2: {[FEES]: '0.65'}}));

    assert.equal(packages[1].package.packageCustoms.customsFees, '0.65');
});

test('writes the shown package through its input', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '5.00', '')];
    const {preview, requests, respond, inputValues} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], response({1: {[FEES]: '4.35'}, 2: {[FEES]: '0.65'}}));

    assert.equal(inputValues[FEES], '4.35');
    assert.equal(packages[0].package.packageCustoms.customsFees, '4.35');
});

test('ignores the response to an older request', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '5.00', '')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    preview.sendNow();
    respond(requests[0], response({2: {[FEES]: '9.99'}}));

    assert.equal(packages[1].package.packageCustoms.customsFees, '5.00');
});

test('keeps a value that changed while the request was running', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '5.00', '')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    packages[1].package.packageCustoms.customsFees = '3.00';
    respond(requests[0], response({2: {[FEES]: '0.65'}}));

    assert.equal(packages[1].package.packageCustoms.customsFees, '3.00');
});

test('keeps a value set by hand', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '4.00', 'manual')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], response({2: {[FEES]: '0.65'}}));

    assert.equal(packages[1].package.packageCustoms.customsFees, '4.00');
});

test('typing a value marks it as set by hand, clearing it lets the server compute it again', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '5.00', '')];
    const {preview, requests, respond, inputValues} = loadPopup(packages);
    preview.sendNow();
    respond(requests[0], response({}));

    preview.onInputChange('package', 'packageCustoms', 'customsFees', '4.00');
    assert.equal(packages[0].package.packageCustoms.postalChargesEdited, 'manual');
    assert.equal(inputValues[FLAG], 'manual');

    // the popup drops empty values, so the flag must keep one
    preview.onInputChange('package', 'packageCustoms', 'customsFees', '');
    assert.equal(packages[0].package.packageCustoms.postalChargesEdited, 'auto');
});

test('its own writes do not mark a value as set by hand', () => {
    const packages = [packageWithFees(1, '5.00', ''), packageWithFees(2, '5.00', '')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], response({1: {[FEES]: '4.35'}}));
    preview.onInputChange('package', 'packageCustoms', 'customsFees', '4.35');

    assert.equal(packages[0].package.packageCustoms.postalChargesEdited, 'auto');
});

test('shows the notices of the response', () => {
    const packages = [packageWithFees(1, '5.00', '')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], {values: {}, editedFlags: {[FEES]: FLAG}, messages: ['1.50 of 5.00 are not declared.']});

    assert.deepEqual(preview.notices(), ['1.50 of 5.00 are not declared.']);
});

test('stops asking when the carrier computes nothing', () => {
    const packages = [packageWithFees(1, '5.00', '')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], {values: {}, editedFlags: {}, messages: []});
    preview.sendNow();

    assert.equal(requests.length, 1);
});

test('a cleared value that the popup dropped is filled by the server', () => {
    const packages = [packageWithFees(1, '5.00', 'auto'), packageWithFees(2, '5.00', 'auto')];
    delete packages[0].package.packageCustoms.customsFees;
    const {preview, requests, respond, inputValues} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], response({1: {[FEES]: '4.35'}, 2: {[FEES]: '0.65'}}));

    assert.equal(inputValues[FEES], '4.35');
});

test('an error without message leaves values and notices as they are', () => {
    const packages = [packageWithFees(1, '5.00', 'auto'), packageWithFees(2, '5.00', 'auto')];
    const {preview, requests, respond} = loadPopup(packages);

    preview.sendNow();
    respond(requests[0], {values: {}, editedFlags: {[FEES]: FLAG}, messages: ['1.00 of 5.00 are not declared.']});
    preview.sendNow();
    respond(requests[1], {error: true, message: ''});

    assert.deepEqual(preview.notices(), ['1.00 of 5.00 are not declared.']);
    assert.equal(packages[1].package.packageCustoms.customsFees, '5.00');
});

test('a value typed before the first preview answered is marked as set by hand', () => {
    const packages = [packageWithFees(1, '5.00', 'auto')];
    const {preview} = loadPopup(packages, {[FEES]: FLAG});

    preview.onInputChange('package', 'packageCustoms', 'customsFees', '4.00');

    assert.equal(packages[0].package.packageCustoms.postalChargesEdited, 'manual');
});
