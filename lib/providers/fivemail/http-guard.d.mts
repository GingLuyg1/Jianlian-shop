export declare const MAX_FIVEMAIL_RESPONSE_BYTES: number;
export declare function isRedirectStatus(status: number): boolean;
export declare function readBoundedResponseText(response: Response, maxBytes?: number): Promise<string>;
