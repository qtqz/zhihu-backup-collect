// Tampermonkey 的沙箱 window 与 postMessage 事件的 source 不是同一个对象。
// JSZip 依赖的 setimmediate 会因此永远收不到回调；在它加载前提供 setTimeout 版本。
(function installSetImmediateFallback() {
    const scope = typeof window !== "undefined" ? window : globalThis
    if (!scope || typeof scope.setImmediate === "function") return

    const scopeSetTimeout = typeof scope.setTimeout === "function"
        ? scope.setTimeout.bind(scope)
        : setTimeout
    const scopeClearTimeout = typeof scope.clearTimeout === "function"
        ? scope.clearTimeout.bind(scope)
        : clearTimeout

    scope.setImmediate = function setImmediate(callback, ...args) {
        const fn = typeof callback === "function" ? callback : new Function(String(callback))
        return scopeSetTimeout(() => fn(...args), 0)
    }
    scope.clearImmediate = function clearImmediate(handle) {
        scopeClearTimeout(handle)
    }
})()
