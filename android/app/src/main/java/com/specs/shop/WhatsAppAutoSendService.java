package com.specs.shop;

import android.accessibilityservice.AccessibilityService;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import androidx.core.app.NotificationCompat;
import androidx.core.content.FileProvider;

import java.io.File;
import java.net.URLEncoder;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Automated WhatsApp offer sender using AccessibilityService.
 * Strictly follows safety rules:
 * - Immediate no-op when CampaignState.isAutoSendingActive == false.
 * - Chat header verification before sending.
 * - Structural "not on WhatsApp" dialog detection (locale-safe).
 * - Writes CLICKED before performing ACTION_CLICK to prevent double-sends.
 * - Immediately halts on any WhatsApp warning/restriction/ban screen.
 * - Auto-pauses if another app (call, Home, etc.) comes to foreground.
 * - Keeps screen awake via a tiny invisible TYPE_ACCESSIBILITY_OVERLAY window.
 */
public class WhatsAppAutoSendService extends AccessibilityService {

    private static final String CHANNEL_ID = "whatsapp_offer_campaign";
    private static final int NOTIFICATION_ID = 4201;
    private static final long DEBOUNCE_MS = 300L;
    private static final long CHAT_TIMEOUT_MS = 12000L;
    private static final long POST_SEND_WAIT_MS = 1500L;
    private static final Pattern TEN_DIGIT_PATTERN = Pattern.compile("[6-9][0-9]{9}");

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Random random = new Random();

    private View keepAwakeOverlay = null;
    private boolean decisionScheduled = false;
    private boolean inCooldown = false;
    private int cooldownSecondsLeft = 0;

    private final Runnable decisionRunnable = this::evaluateCurrentScreen;
    private final Runnable timeoutRunnable = this::onChatTimeout;
    private final Runnable nextStepRunnable = this::advanceToNext;
    private final Runnable cooldownTickRunnable = this::tickCooldown;

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        CampaignState.serviceInstance = this;
        createNotificationChannel();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (!CampaignState.isAutoSendingActive || CampaignState.isPaused || inCooldown) {
            return;
        }
        if (event == null) return;

        CharSequence pkgSeq = event.getPackageName();
        String pkg = pkgSeq != null ? pkgSeq.toString() : "";

        // Detect foreground interruption (user pressed Home, switched apps, incoming call UI, etc.)
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && !pkg.isEmpty()) {
            boolean allowedPkg = pkg.equals("com.whatsapp")
                    || pkg.equals("com.whatsapp.w4b")
                    || pkg.equals(getPackageName())
                    || pkg.equals("com.android.systemui")
                    || pkg.equals("android");
            if (!allowedPkg && CampaignState.waitingForChat) {
                pauseFromService("Paused — switched to another app");
                return;
            }
        }

        if (!CampaignState.waitingForChat || CampaignState.currentRecipient == null) {
            return;
        }

        if (!pkg.equals("com.whatsapp") && !pkg.equals("com.whatsapp.w4b")) {
            return;
        }

        // Debounce rapid content-change events (~300ms)
        if (!decisionScheduled) {
            decisionScheduled = true;
            handler.postDelayed(decisionRunnable, DEBOUNCE_MS);
        }
    }

    @Override
    public void onInterrupt() {
        pauseFromService("Accessibility service interrupted");
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        cancelAllCallbacks();
        removeKeepAwakeOverlay();
        CampaignState.serviceInstance = null;
        if (CampaignState.isAutoSendingActive) {
            CampaignState.isAutoSendingActive = false;
            CampaignState.emitCampaignState(CampaignState.campaignId, "PAUSED", "Service stopped");
        }
    }

    public void beginCampaignExecution() {
        handler.post(() -> {
            inCooldown = false;
            addKeepAwakeOverlay();
            updateNotification("Starting offer campaign...", 0, CampaignState.totalCount);
            advanceToNext();
        });
    }

    public void pauseFromService(String reason) {
        handler.post(() -> {
            if (!CampaignState.isAutoSendingActive) return;
            CampaignState.isPaused = true;
            CampaignState.waitingForChat = false;
            cancelAllCallbacks();
            removeKeepAwakeOverlay();
            CampaignState.emitCampaignState(CampaignState.campaignId, "PAUSED", reason);
            updateNotification(reason, CampaignState.sentCount, CampaignState.totalCount);
        });
    }

    public void resumeFromService() {
        handler.post(() -> {
            if (!CampaignState.isAutoSendingActive) return;
            CampaignState.isPaused = false;
            inCooldown = false;
            addKeepAwakeOverlay();
            CampaignState.emitCampaignState(CampaignState.campaignId, "RUNNING", "");
            advanceToNext();
        });
    }

    public void stopFromService(String finalStatus, String reason) {
        handler.post(() -> {
            long cId = CampaignState.campaignId;
            cancelAllCallbacks();
            removeKeepAwakeOverlay();
            CampaignState.emitCampaignState(cId, finalStatus, reason);
            updateNotification(reason != null && !reason.isEmpty() ? reason : "Campaign " + finalStatus.toLowerCase(Locale.ROOT),
                    CampaignState.sentCount, CampaignState.totalCount);
            CampaignState.reset();
        });
    }

    public void skipCurrentFromService() {
        handler.post(() -> {
            if (!CampaignState.isAutoSendingActive) return;
            CampaignState.Recipient r = CampaignState.currentRecipient;
            handler.removeCallbacks(timeoutRunnable);
            handler.removeCallbacks(decisionRunnable);
            decisionScheduled = false;
            CampaignState.waitingForChat = false;
            if (r != null && !r.clickedSend) {
                CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "SKIPPED", "Skipped by user");
            }
            handler.postDelayed(nextStepRunnable, 600L);
        });
    }

    private void advanceToNext() {
        if (!CampaignState.isAutoSendingActive || CampaignState.isPaused) return;

        // Global daily cap reached
        if (CampaignState.sentCount >= CampaignState.remainingDailyCap) {
            stopFromService("PAUSED", "Daily send limit reached — resume tomorrow");
            return;
        }

        // Cooldown break every N messages
        if (CampaignState.cooldownEvery > 0
                && CampaignState.sentSinceCooldown > 0
                && CampaignState.sentSinceCooldown >= CampaignState.cooldownEvery) {
            CampaignState.sentSinceCooldown = 0;
            int minMs = Math.max(30000, CampaignState.cooldownMinMs);
            int maxMs = Math.max(minMs, CampaignState.cooldownMaxMs);
            int cooldownMs = minMs + (maxMs > minMs ? random.nextInt(maxMs - minMs + 1) : 0);
            cooldownSecondsLeft = cooldownMs / 1000;
            inCooldown = true;
            updateNotification("Cooldown break (" + cooldownSecondsLeft + "s left)", CampaignState.sentCount, CampaignState.totalCount);
            CampaignState.emitCooldownTick(CampaignState.campaignId, cooldownSecondsLeft);
            handler.postDelayed(cooldownTickRunnable, 1000L);
            return;
        }

        // Safety check: if campaign expects a photo, pause instead of silently sending text-only
        if (CampaignState.imageCacheFile != null && !CampaignState.imageCacheFile.isEmpty()) {
            File expectedPhoto = new File(getCacheDir(), CampaignState.imageCacheFile);
            if (!expectedPhoto.exists()) {
                pauseFromService("Paused — offer photo was cleared from phone cache");
                return;
            }
        }

        int nextIdx = CampaignState.currentIndex + 1;
        if (nextIdx >= CampaignState.queue.size()) {
            stopFromService("COMPLETED", "All queued messages processed");
            return;
        }

        CampaignState.currentIndex = nextIdx;
        CampaignState.Recipient r = CampaignState.queue.get(nextIdx);
        CampaignState.currentRecipient = r;
        r.attempted = true;
        r.clickedSend = false;

        CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "IN_PROGRESS", "");
        updateNotification("Sending to " + r.name + " (" + (nextIdx + 1) + "/" + CampaignState.totalCount + ")",
                CampaignState.sentCount, CampaignState.totalCount);

        boolean launched = launchWhatsAppForRecipient(r);
        if (!launched) {
            CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "FAILED", "Could not open WhatsApp");
            CampaignState.waitingForChat = false;
            scheduleNextAfterDelay();
            return;
        }

        CampaignState.waitingForChat = true;
        CampaignState.chatLaunchedAt = System.currentTimeMillis();
        handler.removeCallbacks(timeoutRunnable);
        handler.postDelayed(timeoutRunnable, CHAT_TIMEOUT_MS);
    }

    private void tickCooldown() {
        if (!CampaignState.isAutoSendingActive || CampaignState.isPaused || !inCooldown) {
            return;
        }
        cooldownSecondsLeft--;
        if (cooldownSecondsLeft <= 0) {
            inCooldown = false;
            CampaignState.emitCooldownTick(CampaignState.campaignId, 0);
            advanceToNext();
        } else {
            CampaignState.emitCooldownTick(CampaignState.campaignId, cooldownSecondsLeft);
            if (cooldownSecondsLeft % 15 == 0) {
                updateNotification("Cooldown break (" + cooldownSecondsLeft + "s left)", CampaignState.sentCount, CampaignState.totalCount);
            }
            handler.postDelayed(cooldownTickRunnable, 1000L);
        }
    }

    private boolean launchWhatsAppForRecipient(CampaignState.Recipient r) {
        try {
            String targetPkg = CampaignState.whatsappPackage;
            if (CampaignState.imageCacheFile != null && !CampaignState.imageCacheFile.isEmpty()) {
                File cacheFile = new File(getCacheDir(), CampaignState.imageCacheFile);
                if (cacheFile.exists()) {
                    Uri contentUri = FileProvider.getUriForFile(
                            this,
                            getPackageName() + ".fileprovider",
                            cacheFile
                    );
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("image/*");
                    sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                    sendIntent.putExtra(Intent.EXTRA_TEXT, r.message);
                    sendIntent.putExtra("jid", r.phoneNormalized + "@s.whatsapp.net");
                    sendIntent.setPackage(targetPkg);
                    sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(sendIntent);
                    return true;
                }
            }

            // Text-only (recommended default for Auto mode)
            String encoded = URLEncoder.encode(r.message, "UTF-8");
            Uri uri = Uri.parse("https://wa.me/" + r.phoneNormalized + "?text=" + encoded);
            Intent viewIntent = new Intent(Intent.ACTION_VIEW, uri);
            viewIntent.setPackage(targetPkg);
            viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(viewIntent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void evaluateCurrentScreen() {
        decisionScheduled = false;
        if (!CampaignState.isAutoSendingActive || CampaignState.isPaused || !CampaignState.waitingForChat) {
            return;
        }

        CampaignState.Recipient r = CampaignState.currentRecipient;
        if (r == null || r.clickedSend) return;

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;

        try {
            String pkg = root.getPackageName() != null ? root.getPackageName().toString() : CampaignState.whatsappPackage;
            String allTextLower = collectVisibleTextLower(root);

            // 1. Check for WhatsApp warning / restriction / ban screen -> HALT IMMEDIATELY
            if (isRestrictionOrBanScreen(allTextLower)) {
                CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "FAILED", "WhatsApp warning/restriction detected");
                stopFromService("HALTED_BY_WHATSAPP", "Stopped immediately — WhatsApp showed a warning/restriction screen");
                return;
            }

            // 2. Check for contact picker fallback (when image + jid isn't supported by WhatsApp version)
            if (isContactPickerScreen(root, pkg, allTextLower)) {
                finishCurrent(r, "FAILED", "WhatsApp opened contact picker — use Text-only in Auto mode", true);
                return;
            }

            // 3. Structural "Not on WhatsApp" dialog check
            AccessibilityNodeInfo dialogOk = findNotOnWhatsAppOkButton(root, pkg, allTextLower);
            if (dialogOk != null) {
                dialogOk.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                finishCurrent(r, "NOT_ON_WHATSAPP", "Number not registered on WhatsApp", true);
                return;
            }

            // 4. Find Send button (both chat screen and image caption screen use <pkg>:id/send)
            AccessibilityNodeInfo sendBtn = findSendButton(root, pkg);
            if (sendBtn == null) {
                // Screen still loading — wait for next event or timeout
                return;
            }

            // 5. Critical: Verify correct chat header (skip only for image caption screen which may not expose full chat header)
            boolean isCaptionScreen = !CampaignState.imageCacheFile.isEmpty() && isMediaCaptionScreen(root, pkg);
            if (!isCaptionScreen) {
                HeaderCheckResult headerCheck = verifyChatHeader(root, pkg, r);
                if (headerCheck == HeaderCheckResult.MISMATCH) {
                    finishCurrent(r, "FAILED", "Chat header did not match target customer — aborted to avoid wrong chat", true);
                    return;
                }
                if (headerCheck == HeaderCheckResult.UNREADABLE) {
                    // Header not loaded yet — let subsequent event or timeout handle it
                    return;
                }
            }

            // 6. Double-send protection: write CLICKED before tapping Send
            r.clickedSend = true;
            CampaignState.waitingForChat = false;
            handler.removeCallbacks(timeoutRunnable);
            CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "CLICKED", "");

            boolean clicked = sendBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            if (!clicked && sendBtn.getParent() != null) {
                clicked = sendBtn.getParent().performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }

            if (clicked) {
                CampaignState.sentCount++;
                CampaignState.sentSinceCooldown++;
                CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "SENT", "");
                handler.postDelayed(() -> {
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    scheduleNextAfterDelay();
                }, POST_SEND_WAIT_MS);
            } else {
                // Mark NEEDS_REVIEW since we already emitted CLICKED
                CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "NEEDS_REVIEW", "Could not confirm Send tap");
                handler.postDelayed(() -> {
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    scheduleNextAfterDelay();
                }, 700L);
            }
        } finally {
            root.recycle();
        }
    }

    private enum HeaderCheckResult {
        MATCH, MISMATCH, UNREADABLE
    }

    private HeaderCheckResult verifyChatHeader(AccessibilityNodeInfo root, String pkg, CampaignState.Recipient r) {
        String headerText = findChatHeaderText(root, pkg);
        if (headerText == null || headerText.trim().isEmpty()) {
            return HeaderCheckResult.UNREADABLE;
        }

        String normalizedHeaderDigits = headerText.replaceAll("[^0-9]", "");
        String targetLast10 = r.phoneNormalized.length() >= 10
                ? r.phoneNormalized.substring(r.phoneNormalized.length() - 10)
                : r.phoneNormalized;

        // Strong match: last 10 digits match
        if (normalizedHeaderDigits.contains(targetLast10)) {
            return HeaderCheckResult.MATCH;
        }

        // If header clearly shows a DIFFERENT 10-digit Indian mobile number, abort!
        Matcher m = TEN_DIGIT_PATTERN.matcher(normalizedHeaderDigits);
        if (m.find()) {
            return HeaderCheckResult.MISMATCH;
        }

        // Contact may be saved by name in phonebook: match customer name token (min 3 chars)
        if (r.name != null && !r.name.trim().isEmpty()) {
            String headerLower = headerText.toLowerCase(Locale.ROOT);
            String[] tokens = r.name.toLowerCase(Locale.ROOT).trim().split("\\s+");
            for (String token : tokens) {
                if (token.length() >= 3 && headerLower.contains(token)) {
                    return HeaderCheckResult.MATCH;
                }
            }
        }

        // Avoid blocking contacts saved under a nickname if no conflicting phone number is shown,
        // but only allow after a short grace window once the composer text is confirmed present.
        if (hasMessageComposer(root, pkg)) {
            long elapsed = System.currentTimeMillis() - CampaignState.chatLaunchedAt;
            if (elapsed > 1500L) {
                return HeaderCheckResult.MISMATCH;
            }
        }
        return HeaderCheckResult.UNREADABLE;
    }

    private String findChatHeaderText(AccessibilityNodeInfo root, String pkg) {
        String[] candidateIds = new String[]{
                pkg + ":id/conversation_contact_name",
                pkg + ":id/title",
                pkg + ":id/contact_name"
        };
        for (String id : candidateIds) {
            List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByViewId(id);
            if (nodes != null) {
                for (AccessibilityNodeInfo n : nodes) {
                    if (n.getText() != null && n.getText().length() > 0) {
                        return n.getText().toString();
                    }
                }
            }
        }
        return null;
    }

    private boolean isRestrictionOrBanScreen(String textLower) {
        if (textLower == null || textLower.isEmpty()) return false;
        return textLower.contains("account is restricted")
                || textLower.contains("temporarily banned")
                || textLower.contains("not allowed to use whatsapp")
                || textLower.contains("this account can no longer use whatsapp")
                || textLower.contains("account banned")
                || textLower.contains("suspended")
                || textLower.contains("verify your phone number");
    }

    private boolean isContactPickerScreen(AccessibilityNodeInfo root, String pkg, String textLower) {
        if (CampaignState.imageCacheFile == null || CampaignState.imageCacheFile.isEmpty()) {
            return false;
        }
        boolean hasComposer = hasMessageComposer(root, pkg);
        boolean hasCaption = isMediaCaptionScreen(root, pkg);
        boolean hasContactPickerList = !safeFind(root, pkg + ":id/contactpicker_row_name").isEmpty();
        return !hasComposer && !hasCaption && hasContactPickerList;
    }

    private boolean isMediaCaptionScreen(AccessibilityNodeInfo root, String pkg) {
        return !safeFind(root, pkg + ":id/caption").isEmpty()
                || !safeFind(root, pkg + ":id/media_caption").isEmpty();
    }

    private AccessibilityNodeInfo findNotOnWhatsAppOkButton(AccessibilityNodeInfo root, String pkg, String textLower) {
        List<AccessibilityNodeInfo> okButtons = safeFind(root, "android:id/button1");
        if (okButtons.isEmpty()) return null;

        // Structural check: alert dialog present with NO composer, NO send button, and NO contact picker
        boolean hasComposer = hasMessageComposer(root, pkg);
        boolean hasCaption = isMediaCaptionScreen(root, pkg);
        boolean hasSend = findSendButton(root, pkg) != null;
        boolean hasPicker = !safeFind(root, pkg + ":id/contactpicker_row_name").isEmpty();
        if (!hasComposer && !hasCaption && !hasSend && !hasPicker) {
            // Verify negative wording across English/Hindi/Gujarati so unrelated dialogs are not auto-dismissed
            boolean hasAlertHint = textLower.contains("isn't on whatsapp")
                    || textLower.contains("not on whatsapp")
                    || textLower.contains("whatsapp")
                    || textLower.contains("invalid")
                    || textLower.contains("number")
                    || textLower.contains("नंबर")
                    || textLower.contains("अमान्य")
                    || textLower.contains("નંબર")
                    || textLower.contains("અમાન્ય");
            if (hasAlertHint) {
                return okButtons.get(0);
            }
        }
        return null;
    }

    private boolean hasMessageComposer(AccessibilityNodeInfo root, String pkg) {
        return !safeFind(root, pkg + ":id/entry").isEmpty();
    }

    private AccessibilityNodeInfo findSendButton(AccessibilityNodeInfo root, String pkg) {
        List<AccessibilityNodeInfo> byId = safeFind(root, pkg + ":id/send");
        for (AccessibilityNodeInfo node : byId) {
            if (node.isVisibleToUser() && node.isClickable()) {
                return node;
            }
        }
        // Only run geometric fallback when actually inside a chat composer or media caption screen
        if (!hasMessageComposer(root, pkg) && !isMediaCaptionScreen(root, pkg)) {
            return null;
        }
        // Fallback: bottom-right clickable ImageButton/ImageView (locale-safe geometric check)
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int minTop = (int) (dm.heightPixels * 0.45);
        int minLeft = (int) (dm.widthPixels * 0.72);
        return findBottomRightSendFallback(root, minTop, minLeft);
    }

    private AccessibilityNodeInfo findBottomRightSendFallback(AccessibilityNodeInfo node, int minTop, int minLeft) {
        if (node == null) return null;
        CharSequence cls = node.getClassName();
        CharSequence desc = node.getContentDescription();
        String descLower = desc != null ? desc.toString().toLowerCase(Locale.ROOT) : "";
        if (node.isClickable() && node.isVisibleToUser() && cls != null) {
            String c = cls.toString();
            if (c.contains("ImageButton") || c.contains("ImageView")) {
                // Never accidentally tap the voice-note / microphone button
                boolean isMicOrVoice = descLower.contains("voice")
                        || descLower.contains("mic")
                        || descLower.contains("record")
                        || descLower.contains("audio")
                        || descLower.contains("वॉयस")
                        || descLower.contains("ઓડિયો");
                if (isMicOrVoice) {
                    return null;
                }
                if (descLower.contains("send") || descLower.contains("भेजें") || descLower.contains("મોકલો")) {
                    return node;
                }
                Rect rect = new Rect();
                node.getBoundsInScreen(rect);
                if (rect.top >= minTop && rect.left >= minLeft && rect.width() > 40 && rect.height() > 40) {
                    return node;
                }
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findBottomRightSendFallback(child, minTop, minLeft);
                if (found != null) return found;
            }
        }
        return null;
    }

    private List<AccessibilityNodeInfo> safeFind(AccessibilityNodeInfo root, String viewId) {
        try {
            List<AccessibilityNodeInfo> list = root.findAccessibilityNodeInfosByViewId(viewId);
            return list != null ? list : java.util.Collections.emptyList();
        } catch (Exception e) {
            return java.util.Collections.emptyList();
        }
    }

    private String collectVisibleTextLower(AccessibilityNodeInfo node) {
        StringBuilder sb = new StringBuilder();
        collectTextRecursive(node, sb, 0);
        return sb.toString().toLowerCase(Locale.ROOT);
    }

    private void collectTextRecursive(AccessibilityNodeInfo node, StringBuilder sb, int depth) {
        if (node == null || depth > 12 || sb.length() > 4000) return;
        if (node.getText() != null) {
            sb.append(node.getText()).append(' ');
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            collectTextRecursive(node.getChild(i), sb, depth + 1);
        }
    }

    private void finishCurrent(CampaignState.Recipient r, String status, String reason, boolean navigateBack) {
        handler.removeCallbacks(timeoutRunnable);
        CampaignState.waitingForChat = false;
        CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, status, reason);
        if (navigateBack) {
            handler.postDelayed(() -> {
                performGlobalAction(GLOBAL_ACTION_BACK);
                scheduleNextAfterDelay();
            }, 600L);
        } else {
            scheduleNextAfterDelay();
        }
    }

    private void onChatTimeout() {
        if (!CampaignState.isAutoSendingActive || CampaignState.isPaused || !CampaignState.waitingForChat) {
            return;
        }
        CampaignState.Recipient r = CampaignState.currentRecipient;
        CampaignState.waitingForChat = false;
        if (r != null && !r.clickedSend) {
            CampaignState.emitRecipientStatus(CampaignState.campaignId, r.id, "FAILED", "Timed out waiting for WhatsApp");
        }
        performGlobalAction(GLOBAL_ACTION_BACK);
        scheduleNextAfterDelay();
    }

    private void scheduleNextAfterDelay() {
        if (!CampaignState.isAutoSendingActive || CampaignState.isPaused) return;
        int minMs = Math.max(3000, CampaignState.minDelayMs);
        int maxMs = Math.max(minMs, CampaignState.maxDelayMs);
        int delay = minMs + (maxMs > minMs ? random.nextInt(maxMs - minMs + 1) : 0);
        handler.removeCallbacks(nextStepRunnable);
        handler.postDelayed(nextStepRunnable, delay);
    }

    private void cancelAllCallbacks() {
        handler.removeCallbacks(decisionRunnable);
        handler.removeCallbacks(timeoutRunnable);
        handler.removeCallbacks(nextStepRunnable);
        handler.removeCallbacks(cooldownTickRunnable);
        decisionScheduled = false;
    }

    private void addKeepAwakeOverlay() {
        if (keepAwakeOverlay != null) return;
        try {
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm == null) return;
            View overlay = new View(this);
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1
                    ? WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;
            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                    1,
                    1,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                    PixelFormat.TRANSLUCENT
            );
            params.gravity = Gravity.TOP | Gravity.START;
            wm.addView(overlay, params);
            keepAwakeOverlay = overlay;
        } catch (Exception ignored) {
        }
    }

    private void removeKeepAwakeOverlay() {
        if (keepAwakeOverlay == null) return;
        try {
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) {
                wm.removeView(keepAwakeOverlay);
            }
        } catch (Exception ignored) {
        } finally {
            keepAwakeOverlay = null;
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Offer Campaigns",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shows progress while sending WhatsApp offers");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void updateNotification(String text, int sent, int total) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent intent = new Intent(this, MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(
                    this,
                    0,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle("WhatsApp Offer Campaign")
                    .setContentText(text)
                    .setContentIntent(pi)
                    .setOngoing(CampaignState.isAutoSendingActive && !CampaignState.isPaused)
                    .setOnlyAlertOnce(true);
            if (total > 0) {
                builder.setProgress(total, Math.min(sent, total), false);
            }
            nm.notify(NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {
        }
    }
}
