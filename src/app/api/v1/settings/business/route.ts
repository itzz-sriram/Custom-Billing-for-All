import { type NextRequest } from "next/server";
import { z } from "zod";
import { apiActor, ok, parseJson, route } from "@/lib/server/api";
import { requirePermission } from "@/lib/guards";
import { updateBusinessSettings } from "@/lib/services/tenancy";

const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  legalName: z.string().trim().max(120).nullable().optional(),
  addressLine: z.string().trim().max(160).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  pincode: z.string().trim().max(12).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().max(160).nullable().optional(),
  stateCode: z.string().trim().length(2).optional(),
  gstin: z.string().trim().max(20).nullable().optional(),
  pricesIncludeTax: z.boolean().optional(),
  invoiceRounding: z.enum(["none", "nearest"]).optional(),
  discountApprovalPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).optional(),
  invoiceSeries: z.string().regex(/^[A-Z0-9]{2,6}$/).optional(),
  defaultInvoiceNotes: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(req: NextRequest) {
  return route("settings.business.update", async () => {
    const actor = await apiActor(req);
    requirePermission(actor, "settings.write");
    const input = await parseJson(req, schema);
    await updateBusinessSettings(actor, input);
    return ok({ updated: true });
  });
}

export const dynamic = "force-dynamic";
