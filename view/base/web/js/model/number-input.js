define([], function () {
    'use strict';

    /**
     * Read numbers typed into the packaging popup like the server does
     * (Netresearch\ShippingCore\Model\Util\NumberInputParser): dot or comma as decimal separator,
     * a thousands separator only if both appear, nothing else. Magento's utils.parseNumber()
     * is not used because it removes only the first thousands separator.
     *
     * Digits grouped by thousands with one separator and a decimal part after the other one,
     * or digits with at most one separator, which is then the decimal one.
     */
    var PATTERN = /^(?:\d{1,3}(?:([.,])\d{3})+(?!\1)[.,](\d+)|\d+(?:[.,](\d+))?)$/;

    /**
     * @param {string|number} value
     * @return {{integer: string, decimals: string}|null}
     */
    var match = function (value) {
        var trimmed = String(value).trim(),
            matches = PATTERN.exec(trimmed),
            decimals;

        if (matches === null) {
            return null;
        }

        decimals = matches[2] || matches[3] || '';

        return {
            integer: (decimals === '' ? trimmed : trimmed.slice(0, -decimals.length - 1)).replace(/[.,]/g, ''),
            decimals: decimals
        };
    };

    return {
        /**
         * @param {string|number} value
         * @param {number} maxDecimals
         * @return {boolean} Whether the value is a number of at least 0 with at most maxDecimals decimals.
         */
        isValid: function (value, maxDecimals) {
            var parts = match(value);

            // trailing zeros do not change the value, e.g. a weight of 0.100000 as Magento stores it
            return parts !== null && parts.decimals.replace(/0+$/, '').length <= maxDecimals;
        },

        /**
         * @param {string|number} value
         * @return {string} The digits with a dot as decimal separator, empty if the value cannot be read.
         */
        normalize: function (value) {
            var parts = match(value);

            if (parts === null) {
                return '';
            }

            return parts.decimals === '' ? parts.integer : parts.integer + '.' + parts.decimals;
        },

        /**
         * @param {string|number} value
         * @return {number} The number, NaN if the value cannot be read.
         */
        parse: function (value) {
            var normalized = this.normalize(value);

            return normalized === '' ? NaN : Number(normalized);
        },

        /**
         * For arithmetic on typed values: a value that cannot be read counts as 0,
         * its own input shows the validation error.
         *
         * @param {string|number} value
         * @return {number}
         */
        toNumber: function (value) {
            var number = value === undefined || value === null ? NaN : this.parse(value);

            return Number.isNaN(number) ? 0 : number;
        }
    };
});
