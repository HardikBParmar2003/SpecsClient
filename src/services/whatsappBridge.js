import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { buildWaUrl } from '../utils/whatsappOffer';

const NativeWhatsApp = registerPlugin('WhatsAppCampaign');

export const isNativeAndroid = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const whatsappBridge = {
  async getStatus() {
    if (!isNativeAndroid()) {
      return {
        isNative: false,
        accessibilityEnabled: false,
        notificationsEnabled: false,
        whatsappInstalled: false,
        businessInstalled: false,
        isRunning: false,
        isPaused: false,
        sdkInt: 0,
        manufacturer: 'web',
      };
    }
    const res = await NativeWhatsApp.getStatus();
    return { ...res, isNative: true };
  },

  async openAccessibilitySettings() {
    if (!isNativeAndroid()) return;
    return NativeWhatsApp.openAccessibilitySettings();
  },

  async openAppInfo() {
    if (!isNativeAndroid()) return;
    return NativeWhatsApp.openAppInfo();
  },

  async openBatterySettings() {
    if (!isNativeAndroid()) return;
    return NativeWhatsApp.openBatterySettings();
  },

  async requestNotificationPermission() {
    if (!isNativeAndroid()) return { granted: false };
    return NativeWhatsApp.requestNotificationPermission();
  },

  async saveImageToCache(base64Data, fileName = 'offer_poster.jpg') {
    const saved = await Filesystem.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    return { fileName, uri: saved.uri };
  },

  async deleteCachedImage(fileName) {
    if (!fileName || !isNativeAndroid()) return;
    try {
      await Filesystem.deleteFile({
        path: fileName,
        directory: Directory.Cache,
      });
    } catch {
      // File may already be cleared by Android
    }
  },

  async startCampaign(payload) {
    if (!isNativeAndroid()) {
      throw new Error('Auto-send requires the Android APK');
    }
    return NativeWhatsApp.startCampaign(payload);
  },

  async pauseCampaign() {
    if (!isNativeAndroid()) return;
    return NativeWhatsApp.pauseCampaign();
  },

  async resumeCampaign() {
    if (!isNativeAndroid()) return;
    return NativeWhatsApp.resumeCampaign();
  },

  async stopCampaign() {
    if (!isNativeAndroid()) return;
    return NativeWhatsApp.stopCampaign();
  },

  async skipCurrent() {
    if (!isNativeAndroid()) return;
    return NativeWhatsApp.skipCurrent();
  },

  async openManualChat({ phone, message, pkg = 'com.whatsapp', imageCacheFile = null }) {
    if (!isNativeAndroid()) {
      window.open(buildWaUrl(phone, message), '_blank', 'noopener,noreferrer');
      return { opened: true };
    }
    return NativeWhatsApp.openManualChat({
      phone,
      message,
      whatsappPackage: pkg,
      imageCacheFile: imageCacheFile || '',
    });
  },

  async addListener(eventName, cb) {
    if (!isNativeAndroid()) return { remove: () => {} };
    return NativeWhatsApp.addListener(eventName, cb);
  },
};
