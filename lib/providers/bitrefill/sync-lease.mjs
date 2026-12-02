export function createExclusiveTaskRunner(errorCode = "TASK_ALREADY_RUNNING") {
  let active = false;
  return async function runExclusive(task) {
    if (active) throw new Error(errorCode);
    active = true;
    try {
      return await task();
    } finally {
      active = false;
    }
  };
}
