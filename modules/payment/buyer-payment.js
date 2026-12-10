/**
 * ============================================================================
 * modules/payment/buyer-payment.js — BUYER PAYMENT CHECKOUT & EXIT FLOW MODULE (V6.20.14 - LIVE)
 * ============================================================================
 */

(function () {
  window.PaymentModule = {
    launch: function (order) {
      if (typeof window.launchGatewayCheckoutForOrder === 'function') {
        return window.launchGatewayCheckoutForOrder(order);
      }
      return Promise.resolve();
    },
    cancel: function (orderId, token) {
      if (typeof window.cancelGatewayPaymentPopup === 'function') {
        window.cancelGatewayPaymentPopup(orderId, token);
      }
    },
    openThankYou: function (order) {
      if (typeof window.openThankYouReturnPopup === 'function') {
        window.openThankYouReturnPopup(order);
      }
    }
  };
})();
