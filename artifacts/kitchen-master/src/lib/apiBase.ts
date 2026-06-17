import { Capacitor } from '@capacitor/core';

const BASE_PATH = import.meta.env.BASE_URL ?? '/';
const RELATIVE_PREFIX = BASE_PATH.endsWith('/') ? BASE_PATH.slice(0, -1) : BASE_PATH;

const NATIVE_API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export const isNative = Capacitor.isNativePlatform();

// True only in the native iOS app. Used to hide features that must be absent on
// iOS specifically (e.g. public Community browsing, pending UGC moderation for
// Apple Guideline 1.2) while keeping them on Android and web.
export const isIOS = Capacitor.getPlatform() === 'ios';

export const API_PREFIX = isNative && NATIVE_API_BASE ? NATIVE_API_BASE : RELATIVE_PREFIX;
