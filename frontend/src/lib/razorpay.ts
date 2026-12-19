export function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    if ((window as any).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export async function openRazorpayCheckout(opts: {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency?: string;
  name?: string;
  description: string;
  prefillName?: string;
  prefillEmail?: string;
  onSuccess: (payload: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => Promise<void> | void;
  onError?: (reason: string) => void;
}): Promise<void> {
  const loaded = await loadRazorpayScript();
  if (!loaded || !(window as any).Razorpay) {
    opts.onError?.("Could not load Razorpay Checkout script. Check internet connectivity.");
    return;
  }
  const rzp = new (window as any).Razorpay({
    key: opts.keyId,
    amount: opts.amountPaise,
    currency: opts.currency || "INR",
    name: opts.name || "CricPulse Pro",
    description: opts.description,
    order_id: opts.orderId,
    prefill: {
      name: opts.prefillName || "",
      email: opts.prefillEmail || "",
    },
    handler: (response: any) => {
      opts.onSuccess({
        razorpay_order_id: response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature: response.razorpay_signature,
      });
    },
    modal: {
      ondismiss: () => opts.onError?.("Checkout cancelled"),
    },
  });
  rzp.open();
}
