define([
    'underscore',
    'Netresearch_ShippingUi/js/packaging/model/shipment-data',
    'Netresearch_ShippingUi/js/model/number-input'
], function (_, shipmentData, numberInput) {
    "use strict";

    /**
     * Reads through the given selections to find items that are not yet packaged
     *
     * @param selections {[{items: Object, packageId: int}]}
     */
    return function (selections) {
        var availableItems = [];

        shipmentData.getItems().each(function (item) {
            var qtyPacked = selections.reduce(function (carry, selection) {
                var itemSelection = selection['items'][item.id];

                return carry + numberInput.toNumber(itemSelection ? itemSelection['itemDetails']['qty'] : 0);
            }, 0);

            availableItems.push(_.extend({}, item, {qty: item.qty - qtyPacked, qtyToShip: Number(item.qty)}));
        });

        return availableItems;
    };
});
