import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { submitLinkPayment } from "@/lib/payments/service";
import { paymentErrorResponse, requestMeta } from "@/lib/http/payment_routes";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const bodySchema = z.object({ razorpayPaymentId: z.string().max(40) });

/** Records the Razorpay payment id from the payment-page receipt; CloudE5 confirms it before release. */
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Enter the Razorpay payment ID." }, { status: 400 });
    const { id } = await params;
    return NextResponse.json(await submitLinkPayment(session, id, parsed.data, requestMeta(req)));
  } catch (err) {
    return paymentErrorResponse(err, "Submitting the payment");
  }
}
