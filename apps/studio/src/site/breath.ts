/** Lets the browser draw and answer between two pieces of work, so that they never add up to a wait on a slow phone. */
export const breath = () => new Promise<void>((resolve) => setTimeout(resolve))
