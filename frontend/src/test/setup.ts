import '@testing-library/jest-dom'

// Keep jsdom default system language deterministic as zh-CN for legacy component tests;
// i18n unit tests explicitly override navigator.language / navigator.languages as needed.
if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'language', { value: 'zh-CN', configurable: true })
  Object.defineProperty(navigator, 'languages', { value: ['zh-CN', 'zh'], configurable: true })
}

// Node ≥25 在 globalThis 上放置了实验性的 localStorage/sessionStorage 占位（值为 undefined），
// vitest 的 getWindowKeys 因此跳过代理，jsdom 的真实实现到不了测试代码；
// 模块顶层读 localStorage 的代码（如 gemini-config 的动态模型导出）会在导入期崩溃。
for (const name of ['localStorage', 'sessionStorage'] as const) {
  if (typeof globalThis[name] === 'undefined') {
    const jsdomWindow = (globalThis as { jsdom?: { window?: Window } }).jsdom?.window
    const storage = jsdomWindow?.[name]
    if (storage) {
      Object.defineProperty(globalThis, name, { value: storage, configurable: true, writable: true })
    }
  }
}
