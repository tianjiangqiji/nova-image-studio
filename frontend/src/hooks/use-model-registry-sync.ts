'use client';

import { useSyncExternalStore } from 'react';

import { MODEL_REGISTRY_UPDATED_EVENT } from '@/lib/nova-models';

/**
 * 模型注册表更新通知。
 *
 * 设置弹窗保存后（SettingsModal）会调用 syncDynamicModelExports() 把最新注册表
 * 烤进 gemini-config 的模块级目录（MODEL_OPTIONS / MODEL_IMAGE_LIMITS 等）——
 * 这些目录是「就地替换」的同一数组/对象引用，React 组件感知不到变化。
 * 同时会派发 window 事件 nova-model-registry-updated。
 *
 * 组件在渲染这些模块级目录前调用 useModelRegistrySync() 订阅该事件，
 * 保存后无需刷新浏览器即可看到新配置的模型。
 */

type Listener = () => void;

let version = 0;
const listeners = new Set<Listener>();

function notifyListeners(): void {
  version += 1;
  for (const listener of listeners) {
    try {
      listener();
    } catch (error) {
      console.error('[model-registry-sync] listener error', error);
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener(MODEL_REGISTRY_UPDATED_EVENT, notifyListeners);
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return version;
}

function getServerSnapshot(): number {
  return 0;
}

/**
 * 订阅模型注册表更新。返回值仅用于触发重渲染，一般无需使用：
 *
 * useModelRegistrySync();
 */
export function useModelRegistrySync(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
