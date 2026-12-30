interface PaymentForConversion {
  currency: string;
  is_multi_subscription: boolean;
  is_update_payment_method: boolean;
  status?: string | null;
  total_amount: number;
}

interface CheckoutSessionForConversion {
  id: string;
  payment_id?: string | null;
  payment_status?: string | null;
}

export function usdAmountFromSuccessfulPayment(
  payment: PaymentForConversion
): number | null {
  if (
    payment.status !== "succeeded" ||
    payment.currency !== "USD" ||
    payment.is_multi_subscription ||
    payment.is_update_payment_method ||
    !Number.isSafeInteger(payment.total_amount) ||
    payment.total_amount <= 0
  ) {
    return null;
  }

  return payment.total_amount / 100;
}

export function isVerifiedInitialCheckoutPayment(
  payment: {
    checkout_session_id?: string | null;
    payment_id: string;
  },
  checkoutSession: CheckoutSessionForConversion
): boolean {
  return (
    Boolean(payment.checkout_session_id) &&
    checkoutSession.id === payment.checkout_session_id &&
    checkoutSession.payment_id === payment.payment_id &&
    checkoutSession.payment_status === "succeeded"
  );
}
