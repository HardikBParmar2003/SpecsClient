package com.specs.shop;

import java.util.ArrayList;
import java.util.List;

/**
 * Shared in-memory state between WhatsAppCampaignPlugin and WhatsAppAutoSendService.
 * Because this is in-memory only, if Android kills the process isAutoSendingActive resets
 * to false automatically so personal chats are never touched unexpectedly.
 */
public class CampaignState {

    public interface EventListener {
        void onRecipientStatus(long campaignId, long recipientId, String status, String errorReason);
        void onCampaignState(long campaignId, String status, String reason);
        void onCooldownTick(long campaignId, int secondsLeft);
    }

    public static class Recipient {
        public long id;
        public String name;
        public String phoneNormalized;
        public String message;
        public boolean attempted = false;
        public boolean clickedSend = false;

        public Recipient(long id, String name, String phoneNormalized, String message) {
            this.id = id;
            this.name = name;
            this.phoneNormalized = phoneNormalized;
            this.message = message;
        }
    }

    public static volatile boolean isAutoSendingActive = false;
    public static volatile boolean isPaused = false;
    public static volatile long campaignId = -1;
    public static volatile String whatsappPackage = "com.whatsapp";
    public static volatile String imageCacheFile = "";
    public static volatile int minDelayMs = 8000;
    public static volatile int maxDelayMs = 18000;
    public static volatile int cooldownEvery = 35;
    public static volatile int cooldownMinMs = 120000;
    public static volatile int cooldownMaxMs = 180000;
    public static volatile int remainingDailyCap = 200;

    public static volatile int sentCount = 0;
    public static volatile int sentSinceCooldown = 0;
    public static volatile int totalCount = 0;
    public static volatile int currentIndex = -1;
    public static volatile Recipient currentRecipient = null;
    public static volatile boolean waitingForChat = false;
    public static volatile long chatLaunchedAt = 0L;

    public static final List<Recipient> queue = new ArrayList<>();
    public static volatile EventListener listener = null;
    public static volatile WhatsAppAutoSendService serviceInstance = null;

    public static synchronized void reset() {
        isAutoSendingActive = false;
        isPaused = false;
        campaignId = -1;
        imageCacheFile = "";
        sentCount = 0;
        sentSinceCooldown = 0;
        totalCount = 0;
        currentIndex = -1;
        currentRecipient = null;
        waitingForChat = false;
        chatLaunchedAt = 0L;
        queue.clear();
    }

    public static void emitRecipientStatus(long cId, long rId, String status, String reason) {
        EventListener l = listener;
        if (l != null) {
            l.onRecipientStatus(cId, rId, status, reason == null ? "" : reason);
        }
    }

    public static void emitCampaignState(long cId, String status, String reason) {
        EventListener l = listener;
        if (l != null) {
            l.onCampaignState(cId, status, reason == null ? "" : reason);
        }
    }

    public static void emitCooldownTick(long cId, int secondsLeft) {
        EventListener l = listener;
        if (l != null) {
            l.onCooldownTick(cId, secondsLeft);
        }
    }
}
