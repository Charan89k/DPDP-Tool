import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { reviewLinkPayment } from "@/lib/payments/service";
import { dispatchReportDeliveriesInBackground } from "@/lib/payments/delivery";
import { paymentErrorResponse, requestMeta } from "@/lib/http/payment_routes";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ paymentId: string }>;
}

const bodySchema = z.object({ decision: z.enum(["CONFIRM", "REJECT"]), reason: z.string().max(500).optional() });

/** A CloudE5 administrator confirms or rejects a payment made on the Razorpay payment page. */
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const session = await getCurrentSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid decision." }, { status: 400 });
    const { paymentId } = await params;
    const result = await reviewLinkPayment(session, paymentId, parsed.data, requestMeta(req));
    if (result.newlyPaid) after(() => dispatchReportDeliveriesInBackground(paymentId));
    return NextResponse.json(result);
  } catch (err) {
    return paymentErrorResponse(err, "Reviewing the payment");
  }
}
