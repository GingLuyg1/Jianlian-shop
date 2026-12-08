export function isFivemailInboxViewerUrl(url: string | null | undefined): boolean;

export type ExtractedInboxOtp = {
  code: string;
  subject: string;
  from: string;
  snippet: string;
  verifyUrl: string | null;
  date: number | null;
};

export function extractOtpCodeFromInboxMailList(
  mailList: Array<Record<string, unknown>> | null | undefined
): ExtractedInboxOtp | null;
