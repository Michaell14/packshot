/** Safari, and any browser on an iPhone or iPad. No other browser has these events. */
export const isWebKit = () => 'GestureEvent' in globalThis
