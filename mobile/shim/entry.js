import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { installNativeShim } from './native-shim-core.js';

if (Capacitor.isNativePlatform()) {
  installNativeShim({ win: window, Filesystem, Share, cacheDir: Directory.Cache });
}
