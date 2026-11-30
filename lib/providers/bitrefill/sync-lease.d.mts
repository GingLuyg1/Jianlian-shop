export function createExclusiveTaskRunner<T = unknown>(
  errorCode?: string
): (task: () => Promise<T>) => Promise<T>;
