import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const jszipPackage = require.resolve("jszip/package.json")
const jszipSource = fs.readFileSync(path.join(path.dirname(jszipPackage), "dist", "jszip.js"), "utf8")
const shimSource = fs.readFileSync(new URL("../src/core/tampermonkeySandbox.js", import.meta.url), "utf8")

function createTampermonkeyLikeSandbox({ installShim }) {
    const messageListeners = []
    const pageWindow = { name: "page-window" }
    const sandboxWindow = {
        name: "tampermonkey-sandbox-window",
        document: {},
        setTimeout,
        clearTimeout,
        addEventListener(type, listener) {
            if (type === "message") messageListeners.push(listener)
        },
        postMessage(data) {
            // Tampermonkey 沙箱中，事件源是页面 window，不是沙箱 window。
            setTimeout(() => {
                for (const listener of messageListeners) {
                    listener({ source: pageWindow, data })
                }
            }, 0)
        }
    }
    sandboxWindow.window = sandboxWindow
    sandboxWindow.self = sandboxWindow

    if (installShim) {
        vm.runInNewContext(shimSource, {
            window: sandboxWindow,
            globalThis: sandboxWindow,
            setTimeout,
            clearTimeout,
            Function
        })
    }

    const context = vm.createContext({
        window: sandboxWindow,
        self: sandboxWindow,
        console,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        Blob,
        Uint8Array,
        ArrayBuffer,
        DataView,
        Promise,
        TextEncoder,
        TextDecoder
    })
    vm.runInContext(jszipSource, context, { filename: "jszip.js" })
    // 浏览器里 window.setImmediate 就是全局 setImmediate；VM 中需要显式模拟这层关系。
    if (sandboxWindow.setImmediate) context.setImmediate = sandboxWindow.setImmediate
    if (sandboxWindow.clearImmediate) context.clearImmediate = sandboxWindow.clearImmediate
    return sandboxWindow.JSZip
}

async function settleState(promise, timeoutMs = 250) {
    return await Promise.race([
        promise.then(() => "resolved", (error) => `rejected:${error?.message || error}`),
        new Promise((resolve) => setTimeout(() => resolve("timeout"), timeoutMs))
    ])
}

test("入口在业务代码前安装 Tampermonkey setImmediate shim", () => {
    const entry = fs.readFileSync(new URL("../src/entry.ts", import.meta.url), "utf8")
    const shimImport = entry.indexOf('import "./core/tampermonkeySandbox"')
    const indexImport = entry.indexOf('import "./index"')
    assert.notEqual(shimImport, -1)
    assert.notEqual(indexImport, -1)
    assert.ok(shimImport < indexImport)
})

test("JSZip generateAsync 在模拟 Tampermonkey postMessage 沙箱中会挂起，前置 shim 后可完成", async () => {
    const BrokenJSZip = createTampermonkeyLikeSandbox({ installShim: false })
    const brokenZip = new BrokenJSZip()
    brokenZip.file("index.md", "hello")
    assert.equal(await settleState(brokenZip.generateAsync({ type: "uint8array" })), "timeout")

    const FixedJSZip = createTampermonkeyLikeSandbox({ installShim: true })
    const fixedZip = new FixedJSZip()
    fixedZip.file("index.md", "hello")
    assert.equal(await settleState(fixedZip.generateAsync({ type: "uint8array" })), "resolved")
})
