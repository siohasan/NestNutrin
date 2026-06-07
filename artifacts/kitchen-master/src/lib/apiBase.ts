import { Capacitor } from '@capacitor/core';

const BASE_PATH = import.meta.env.BASE_URL ?? '/';
const RELATIVE_PREFIX = BASE_PATH.endsWith('/') ? BASE_PATH.slice(0, -1) : BASE_PATH;

const NATIVE_API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export const isNative = Capacitor.isNativePlatform();

export const API_PREFIX = isNative && NATIVE_API_BASE ? NATIVE_API_BASE : RELATIVE_PREFIX;
