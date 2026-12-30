package com.specs.shop;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.text.TextUtils;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.File;
import java.net.URLEncoder;

@CapacitorPlugin(
        name = "WhatsAppCampaign",
        permissions = {
                @Permission(strings = {Manifest.permission.POST_NOTIFICATIONS}, alias = "notifications")
        }
)
public class WhatsAppCampaignPlugin extends Plugin implements CampaignState.EventListener {

    @Override
    public void load() {
        super.load();
        CampaignState.listener = this;
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (CampaignState.listener == this) {
            CampaignState.listener = null;
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        ret.put("accessibilityEnabled", isAccessibilityServiceEnabled(ctx));
        ret.put("serviceConnected", CampaignState.serviceInstance != null);
        ret.put("notificationsEnabled", areNotificationsEnabled(ctx));
        ret.put("whatsappInstalled", isPackageInstalled(ctx, "com.whatsapp"));
        ret.put("businessInstalled", isPackageInstalled(ctx, "com.whatsapp.w4b"));
        ret.put("isRunning", CampaignState.isAutoSendingActive);
        ret.put("isPaused", CampaignState.isPaused);
        ret.put("campaignId", CampaignState.campaignId);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER.toLowerCase() : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openAppInfo(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void startCampaign(PluginCall call) {
        Context ctx = getContext();
        if (!isAccessibilityServiceEnabled(ctx) || CampaignState.serviceInstance == null) {
            call.reject("Accessibility service is not enabled or not connected. Please enable FourSpecs in Accessibility Settings.");
            return;
        }

        JSArray recipients = call.getArray("recipients");
        if (recipients == null || recipients.length() == 0) {
            call.reject("No pending recipients to send.");
            return;
        }

        String targetPkg = call.getString("whatsappPackage", "com.whatsapp");
        if (!isPackageInstalled(ctx, targetPkg)) {
            call.reject(targetPkg.equals("com.whatsapp.w4b") ? "WhatsApp Business is not installed." : "WhatsApp is not installed.");
            return;
        }

        CampaignState.reset();
        CampaignState.campaignId = call.getLong("campaignId", -1L);
        CampaignState.whatsappPackage = targetPkg;
        CampaignState.imageCacheFile = call.getString("imageCacheFile", "");
        CampaignState.minDelayMs = call.getInt("minDelayMs", 8000);
        CampaignState.maxDelayMs = call.getInt("maxDelayMs", 18000);
        CampaignState.cooldownEvery = call.getInt("cooldownEvery", 35);
        CampaignState.cooldownMinMs = call.getInt("cooldownMinMs", 120000);
        CampaignState.cooldownMaxMs = call.getInt("cooldownMaxMs", 180000);
        CampaignState.remainingDailyCap = call.getInt("remainingDailyCap", 200);

        for (int i = 0; i < recipients.length(); i++) {
            JSONObject obj = recipients.optJSONObject(i);
            if (obj == null) continue;
            long id = obj.optLong("id", -1L);
            String name = obj.optString("name", "Customer");
            String phone = obj.optString("phoneNormalized", "");
            String message = obj.optString("message", "");
            if (id > 0 && !phone.isEmpty() && !message.isEmpty()) {
                CampaignState.queue.add(new CampaignState.Recipient(id, name, phone, message));
            }
        }

        if (CampaignState.queue.isEmpty()) {
            call.reject("No valid recipients in queue.");
            return;
        }

        CampaignState.totalCount = CampaignState.queue.size();
        CampaignState.isAutoSendingActive = true;
        CampaignState.isPaused = false;
        CampaignState.listener = this;

        CampaignState.serviceInstance.beginCampaignExecution();
        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("queuedCount", CampaignState.totalCount);
        call.resolve(ret);
    }

    @PluginMethod
    public void pauseCampaign(PluginCall call) {
        if (CampaignState.serviceInstance != null) {
            CampaignState.serviceInstance.pauseFromService("Paused by user");
        } else {
            CampaignState.isPaused = true;
            CampaignState.emitCampaignState(CampaignState.campaignId, "PAUSED", "Paused by user");
        }
        call.resolve();
    }

    @PluginMethod
    public void resumeCampaign(PluginCall call) {
        if (CampaignState.serviceInstance != null && CampaignState.isAutoSendingActive) {
            CampaignState.serviceInstance.resumeFromService();
            call.resolve();
        } else {
            call.reject("No active paused campaign in memory. Reload pending recipients to restart.");
        }
    }

    @PluginMethod
    public void stopCampaign(PluginCall call) {
        if (CampaignState.serviceInstance != null) {
            CampaignState.serviceInstance.stopFromService("STOPPED", "Stopped by user");
        } else {
            long cId = CampaignState.campaignId;
            CampaignState.reset();
            CampaignState.emitCampaignState(cId, "STOPPED", "Stopped by user");
        }
        call.resolve();
    }

    @PluginMethod
    public void skipCurrent(PluginCall call) {
        if (CampaignState.serviceInstance != null) {
            CampaignState.serviceInstance.skipCurrentFromService();
        }
        call.resolve();
    }

    @PluginMethod
    public void openManualChat(PluginCall call) {
        Context ctx = getContext();
        String phone = call.getString("phone", "");
        String message = call.getString("message", "");
        String targetPkg = call.getString("whatsappPackage", "com.whatsapp");
        String imageCacheFile = call.getString("imageCacheFile", "");

        if (phone.isEmpty()) {
            call.reject("Phone number missing.");
            return;
        }
        if (!isPackageInstalled(ctx, targetPkg)) {
            call.reject("Selected WhatsApp app is not installed.");
            return;
        }

        try {
            boolean imageMissing = false;
            if (imageCacheFile != null && !imageCacheFile.isEmpty()) {
                File cacheFile = new File(ctx.getCacheDir(), imageCacheFile);
                if (cacheFile.exists()) {
                    Uri contentUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", cacheFile);
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("image/*");
                    sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                    sendIntent.putExtra(Intent.EXTRA_TEXT, message);
                    sendIntent.putExtra("jid", phone + "@s.whatsapp.net");
                    sendIntent.setPackage(targetPkg);
                    sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(sendIntent);
                    JSObject ret = new JSObject();
                    ret.put("opened", true);
                    ret.put("imageMissing", false);
                    call.resolve(ret);
                    return;
                } else {
                    imageMissing = true;
                }
            }

            String encoded = URLEncoder.encode(message, "UTF-8");
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/" + phone + "?text=" + encoded));
            intent.setPackage(targetPkg);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            ret.put("imageMissing", imageMissing);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to open WhatsApp: " + e.getMessage());
        }
    }

    @Override
    public void onRecipientStatus(long campaignId, long recipientId, String status, String errorReason) {
        JSObject data = new JSObject();
        data.put("campaignId", campaignId);
        data.put("recipientId", recipientId);
        data.put("status", status);
        data.put("errorReason", errorReason);
        notifyListeners("recipientStatus", data);
    }

    @Override
    public void onCampaignState(long campaignId, String status, String reason) {
        JSObject data = new JSObject();
        data.put("campaignId", campaignId);
        data.put("status", status);
        data.put("reason", reason);
        notifyListeners("campaignState", data);
    }

    @Override
    public void onCooldownTick(long campaignId, int secondsLeft) {
        JSObject data = new JSObject();
        data.put("campaignId", campaignId);
        data.put("secondsLeft", secondsLeft);
        notifyListeners("cooldownTick", data);
    }

    private boolean isAccessibilityServiceEnabled(Context ctx) {
        String expected = new ComponentName(ctx, WhatsAppAutoSendService.class).flattenToString();
        String enabledServices = Settings.Secure.getString(ctx.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        if (TextUtils.isEmpty(enabledServices)) return false;
        TextUtils.SimpleStringSplitter splitter = new TextUtils.SimpleStringSplitter(':');
        splitter.setString(enabledServices);
        while (splitter.hasNext()) {
            String componentName = splitter.next();
            if (componentName.equalsIgnoreCase(expected)) {
                return true;
            }
        }
        return false;
    }

    private boolean areNotificationsEnabled(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isPackageInstalled(Context ctx, String pkg) {
        try {
            ctx.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }
}
