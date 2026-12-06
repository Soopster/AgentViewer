// The app says when it has something worth showing; the startup screen waits for it.
const ready = Promise.withResolvers<void>()

export const markStartupReady = ready.resolve
export const startupReady = ready.promise
