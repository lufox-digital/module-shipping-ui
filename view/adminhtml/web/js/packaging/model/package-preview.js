define([
    'underscore',
    'mage/storage',
    'Netresearch_ShippingUi/js/model/shipping-option/selections',
    'Netresearch_ShippingUi/js/packaging/model/package-state',
    'uiRegistry',
    'ko'
], function (_, storage, selections, packageState, registry, ko) {
    'use strict';

    /**
     * Let the server compute package values while the merchant edits the packaging popup.
     *
     * After a change, the popup's packages are sent to the preview endpoint, which runs the carrier's code
     * for the label request on them. The returned values are written into the packages, unless the merchant
     * set the value by hand or changed it while the request was running. The server computes the values
     * again when the popup is submitted, so a pending or lost preview never changes what is sent.
     */
    var previewUrl = '',
        delay = 300,
        timer = null,
        sequence = 0,
        enabled = true,
        /** @type {Object.<string, string>} By compound code of a computed input, the input marking it as set by hand */
        editedFlags = {},
        /** @type {Object.<string, *>} Values this module wrote into shown inputs, by package id and compound code */
        ownWrites = {},
        notices = ko.observableArray([]);

    /**
     * @param {Object} selection
     * @param {string} compoundCode
     * @return {*}
     */
    var read = function (selection, compoundCode) {
        var codes = compoundCode.split('.'),
            options = selection.package || {};

        return options[codes[0]] ? options[codes[0]][codes[1]] : undefined;
    };

    /**
     * @param {Object} selection
     * @param {string} compoundCode
     * @param {*} value
     */
    var write = function (selection, compoundCode, value) {
        var codes = compoundCode.split('.');

        selection.package = selection.package || {};
        selection.package[codes[0]] = selection.package[codes[0]] || {};
        selection.package[codes[0]][codes[1]] = value;
    };

    /**
     * Write a value of the shown package into its input and into the selections.
     *
     * @param {string} compoundCode
     * @param {*} value
     */
    var writeShown = function (compoundCode, value) {
        var codes = compoundCode.split('.');

        selections.addSelection('package', codes[0], codes[1], false, value);
        registry.get({shippingOptionCode: codes[0], inputCode: codes[1]}, function (component) {
            component.value(value);
        });
    };

    /**
     * @param {*} packageId
     * @return {boolean}
     */
    var isShown = function (packageId) {
        return String(packageId) === String(packageState.currentPackage());
    };

    /**
     * @param {{values: Object, editedFlags: Object, messages: string[], error: boolean, message: string}} response
     * @param {Object[]} sent The packages as they were sent.
     */
    var apply = function (response, sent) {
        var current = selections.getAll();

        if (response.error) {
            // a message is for the merchant, e.g. a number the server cannot read; otherwise the server logged it
            if (response.message) {
                notices([response.message]);
            }

            return;
        }

        if (_.isEmpty(response.values) && _.isEmpty(response.editedFlags) && _.isEmpty(response.messages)) {
            // the carrier computes nothing in the popup
            enabled = false;
            notices([]);
            return;
        }

        editedFlags = _.isEmpty(response.editedFlags) ? editedFlags : response.editedFlags;
        _.each(response.values, function (values, packageId) {
            var selection = _.find(current, function (item) {
                    return String(item.packageId) === String(packageId);
                }),
                sentSelection = _.find(sent, function (item) {
                    return String(item.packageId) === String(packageId);
                });

            if (!selection || !sentSelection) {
                return;
            }

            _.each(values, function (value, compoundCode) {
                var flag = editedFlags[compoundCode],
                    currentValue = read(selection, compoundCode);

                if (flag && read(selection, flag) === 'manual') {
                    // set by hand
                    return;
                }

                if (currentValue !== read(sentSelection, compoundCode) || String(currentValue) === String(value)) {
                    // changed while the request was running, or nothing to do
                    return;
                }

                if (isShown(packageId)) {
                    ownWrites[packageId + '|' + compoundCode] = value;
                    writeShown(compoundCode, value);
                } else {
                    write(selection, compoundCode, value);
                }
            });
        });

        notices(response.messages || []);
    };

    var send = function () {
        var sent,
            requestNumber;

        if (!previewUrl || !enabled) {
            return;
        }

        sent = JSON.parse(JSON.stringify(selections.getAll()));
        requestNumber = ++sequence;
        storage.post(
            previewUrl,
            {data: JSON.stringify({packages: sent})},
            true,
            'application/x-www-form-urlencoded'
        ).done(function (response) {
            if (requestNumber === sequence) {
                apply(response, sent);
            }
        });
    };

    return {
        notices: notices,

        /**
         * Start a popup session.
         *
         * @param {string} url
         * @param {Object.<string, string>} [flags] The hidden inputs marking computed inputs as set by hand,
         *     known before the first preview so that a value typed right away is marked.
         */
        init: function (url, flags) {
            previewUrl = url;
            enabled = true;
            editedFlags = flags || {};
            ownWrites = {};
            notices([]);
        },

        /**
         * Send the packages after the merchant paused.
         */
        schedule: function () {
            clearTimeout(timer);
            timer = setTimeout(send, delay);
        },

        /**
         * Send the packages now.
         */
        sendNow: function () {
            clearTimeout(timer);
            send();
        },

        /**
         * To be called on every input value change of the shown package.
         *
         * A change of a computed input that this module did not write marks the value as set by hand
         * ("manual" in the input the server names), clearing the input lets the server compute it again ("auto").
         *
         * @param {string} section
         * @param {string} optionCode
         * @param {string} inputCode
         * @param {*} value
         */
        onInputChange: function (section, optionCode, inputCode, value) {
            var compoundCode = optionCode + '.' + inputCode,
                ownWriteKey = packageState.currentPackage() + '|' + compoundCode,
                flag = editedFlags[compoundCode];

            if (section === 'package' && ownWrites.hasOwnProperty(ownWriteKey)
                && String(ownWrites[ownWriteKey]) === String(value)
            ) {
                delete ownWrites[ownWriteKey];
                return;
            }

            if (section === 'package' && flag) {
                // the popup drops empty values, so the flag always has one
                writeShown(flag, value === '' || value === null || value === undefined ? 'auto' : 'manual');
            }

            this.schedule();
        }
    };
});
