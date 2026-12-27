export const MANUAL_FORM_MAX_ORDER_QUANTITY: number;

export type ManualOrderFormType = "shipping_address" | "phone_recharge" | "esim_manual";

export type ManualOrderFormField = {
  name: string;
  label: string;
  type: "text" | "textarea";
  required: boolean;
  placeholder: string;
};

export type ManualOrderAcgWidget = {
  cn: string;
  name: string;
  type: "text" | "textarea";
  placeholder: string;
  regex: string;
  error: string;
};

export type ManualOrderFormSpec = {
  formType: ManualOrderFormType;
  maxQuantity: number;
  fields: ManualOrderFormField[];
  acgWidgets: ManualOrderAcgWidget[];
};

export type SerializedB2bOrderForm = {
  form_type: ManualOrderFormType;
  max_quantity: number;
  fields: ManualOrderFormField[];
};

export type ManualOrderFormValidationResult =
  | {
      ok: true;
      formType: ManualOrderFormType;
      normalizedForm: Record<string, string>;
      shippingAddress: Record<string, string> | null;
      customerName: string | null;
      customerPhone: string | null;
      noteSummary: string;
    }
  | {
      ok: false;
      error: string;
    };

export function resolveManualOrderFormSpec(
  productRow: Record<string, unknown>,
  skuRow?: Record<string, unknown> | null
): ManualOrderFormSpec | null;

export function serializeB2bOrderForm(
  spec: ManualOrderFormSpec | null | undefined
): SerializedB2bOrderForm | null;

export function extractAndValidateManualOrderForm(
  spec: ManualOrderFormSpec | null | undefined,
  rawInput?: Record<string, unknown> | null,
  fallbackContact?: string
): ManualOrderFormValidationResult;
