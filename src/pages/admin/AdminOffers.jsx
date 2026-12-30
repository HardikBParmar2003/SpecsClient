import React, { useState, useEffect, useMemo, useRef } from 'react';
import { App as CapApp } from '@capacitor/app';
import { toast } from 'react-hot-toast';
import {
  HiOutlineSpeakerphone,
  HiOutlinePhotograph,
  HiOutlineCog,
  HiOutlinePlay,
  HiOutlineTrash,
  HiOutlineClock,
  HiOutlineEye,
  HiOutlineUserGroup,
  HiOutlineX,
  HiCheck,
} from 'react-icons/hi';
import { db } from '../../services/db';
import { shopConfig } from '../../config/shop';
import { whatsappBridge, isNativeAndroid } from '../../services/whatsappBridge';
import {
  STOP_FOOTER,
  DEFAULT_DAILY_CAP,
  COOLDOWN_EVERY_DEFAULT,
  COOLDOWN_MIN_MS,
  COOLDOWN_MAX_MS,
  normalizeIndianPhone,
  buildOfferMessage,
  getTodayKey,
} from '../../utils/whatsappOffer';
import SetupWizard from '../../components/offers/SetupWizard';
import LiveCampaignView from '../../components/offers/LiveCampaignView';
import CustomerPickerModal from '../../components/offers/CustomerPickerModal';
import OfferHistoryModal from '../../components/offers/OfferHistoryModal';
import ConfirmModal from '../../components/shared/ConfirmModal';
import LoadingSpinner from '../../components/shared/LoadingSpinner';

const RISK_STORAGE_KEY = 'fourspecs_whatsapp_offer_risk_ack';

// Built-in safe anti-ban defaults (owners never need to configure these)
const AUTO_MIN_DELAY_SEC = 10;
const AUTO_MAX_DELAY_SEC = 18;

// WhatsApp-friendly offer photo limits
const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB hard input limit
const MAX_FINAL_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB target for fast, reliable WhatsApp sharing
const MAX_IMAGE_DIMENSION = 1600;
const ALLOWED_IMAGE_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const formatFileSize = (bytes) => {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

const estimateBase64Bytes = (dataUrl) => {
  const b64 = (dataUrl.split(',')[1] || '');
  return Math.floor((b64.length * 3) / 4);
};

const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });

const loadImageElement = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
    img.src = src;
  });

async function prepareOfferImage(file) {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select an image file (JPG, PNG, or WebP)');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Photo is too large (max 10 MB). Please choose a smaller image.');
  }

  const originalDataUrl = await readFileAsDataUrl(file);
  const originalExt = ALLOWED_IMAGE_EXT[file.type];

  // If already a supported format and <= 2 MB, keep original quality & extension
  if (originalExt && file.size <= MAX_FINAL_IMAGE_BYTES) {
    return {
      dataUrl: originalDataUrl,
      base64: originalDataUrl.split(',')[1],
      fileName: `offer_${Date.now()}.${originalExt}`,
      sizeBytes: file.size,
      wasCompressed: false,
    };
  }

  // Otherwise resize & compress to JPEG under 2 MB
  const img = await loadImageElement(originalDataUrl);
  let { width, height } = img;
  const maxSide = Math.max(width, height);
  if (maxSide > MAX_IMAGE_DIMENSION) {
    const scale = MAX_IMAGE_DIMENSION / maxSide;
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let compressedUrl = '';
  let finalBytes = Infinity;
  for (const quality of [0.85, 0.72, 0.58]) {
    compressedUrl = canvas.toDataURL('image/jpeg', quality);
    finalBytes = estimateBase64Bytes(compressedUrl);
    if (finalBytes <= MAX_FINAL_IMAGE_BYTES) break;
  }

  if (finalBytes > MAX_FINAL_IMAGE_BYTES) {
    throw new Error('Photo is still over 2 MB after compression. Please pick a smaller image.');
  }

  return {
    dataUrl: compressedUrl,
    base64: compressedUrl.split(',')[1],
    fileName: `offer_${Date.now()}.jpg`,
    sizeBytes: finalBytes,
    wasCompressed: true,
  };
}

const DEFAULT_TEMPLATE = `Hi {name}!\n\nSpecial offer at {shop_name} — get flat 20% off on new frames & lenses this week!\n\nReply YES to book a free eye checkup.`;

const AdminOffers = () => {
  const [tab, setTab] = useState('create'); // create | live | history | setup
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [campaignStats, setCampaignStats] = useState({});
  const [activeCampaignId, setActiveCampaignId] = useState(null);
  const [activeRecipients, setActiveRecipients] = useState([]);
  const [historyModalCampaign, setHistoryModalCampaign] = useState(null);
  const [historyModalRecipients, setHistoryModalRecipients] = useState([]);
  const [isLoadingHistoryRecipients, setIsLoadingHistoryRecipients] = useState(false);
  const [dailySentToday, setDailySentToday] = useState(0);
  const [deviceStatus, setDeviceStatus] = useState({
    isNative: isNativeAndroid(),
    accessibilityEnabled: false,
    notificationsEnabled: false,
    whatsappInstalled: false,
    businessInstalled: false,
    isRunning: false,
    isPaused: false,
    sdkInt: 0,
    manufacturer: '',
  });
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [riskAccepted, setRiskAccepted] = useState(
    () => localStorage.getItem(RISK_STORAGE_KEY) === 'true'
  );

  // Simple Create Offer state
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [whatsappPkg, setWhatsappPkg] = useState('com.whatsapp');
  const [mode, setMode] = useState('MANUAL'); // MANUAL | AUTO
  const [audienceFilter, setAudienceFilter] = useState('warm'); // warm | all | selected
  const [selectedCustomerIds, setSelectedCustomerIds] = useState([]);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [imageBase64, setImageBase64] = useState('');
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const [imageFileName, setImageFileName] = useState('');
  const [imageSizeBytes, setImageSizeBytes] = useState(0);
  const [isLaunching, setIsLaunching] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [confirmModalData, setConfirmModalData] = useState({ isOpen: false, idToDelete: null });

  const pendingManualRecipientRef = useRef(null);
  const activeCampaignIdRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    activeCampaignIdRef.current = activeCampaignId;
  }, [activeCampaignId]);

  const loadData = async () => {
    const [allUsers, allCampaigns, allRecipients, todayLog] = await Promise.all([
      db.users.toArray(),
      db.offer_campaigns.orderBy('created_at').reverse().toArray(),
      db.offer_recipients.toArray(),
      db.daily_send_log.get(getTodayKey()),
    ]);
    const statsMap = {};
    for (const r of allRecipients) {
      const id = Number(r.campaign_id);
      if (!statsMap[id]) {
        statsMap[id] = { total: 0, sent: 0, pending: 0, failed: 0 };
      }
      statsMap[id].total++;
      if (r.status === 'SENT') statsMap[id].sent++;
      else if (r.status === 'PENDING') statsMap[id].pending++;
      else if (r.status === 'FAILED') statsMap[id].failed++;
    }
    setCustomers(allUsers.filter((u) => !u.role || u.role === 'customer'));
    setCampaigns(allCampaigns);
    setCampaignStats(statsMap);
    setDailySentToday(todayLog?.count || 0);
    return allCampaigns;
  };

  const handleOpenHistoryModal = async (campaign) => {
    setHistoryModalCampaign(campaign);
    setHistoryModalRecipients([]);
    setIsLoadingHistoryRecipients(true);
    try {
      const list = await db.offer_recipients.where({ campaign_id: Number(campaign.id) }).toArray();
      setHistoryModalRecipients(list);
    } finally {
      setIsLoadingHistoryRecipients(false);
    }
  };

  const refreshRecipients = async (campaignId) => {
    if (!campaignId) {
      setActiveRecipients([]);
      return [];
    }
    const list = await db.offer_recipients.where({ campaign_id: Number(campaignId) }).toArray();
    setActiveRecipients(list);
    return list;
  };

  const refreshDeviceStatus = async () => {
    try {
      const s = await whatsappBridge.getStatus();
      setDeviceStatus(s);
      return s;
    } catch (err) {
      console.error('Status check failed:', err);
      return deviceStatus;
    }
  };

  const incrementDailySent = async () => {
    const key = getTodayKey();
    await db.transaction('rw', db.daily_send_log, async () => {
      const existing = await db.daily_send_log.get(key);
      const next = (existing?.count || 0) + 1;
      await db.daily_send_log.put({ date: key, count: next });
      setDailySentToday(next);
    });
  };

  // Initial load + crash recovery (IN_PROGRESS / CLICKED -> NEEDS_REVIEW)
  useEffect(() => {
    (async () => {
      const status = await refreshDeviceStatus();
      const allCampaigns = await loadData();

      if (!status.isRunning) {
        const stuck = await db.offer_recipients
          .filter((r) => r.status === 'IN_PROGRESS' || r.status === 'CLICKED')
          .toArray();
        for (const r of stuck) {
          await db.offer_recipients.update(r.id, {
            status: 'NEEDS_REVIEW',
            error_reason: 'Interrupted before confirmation — check WhatsApp before resending',
            updated_at: new Date(),
          });
        }
        for (const c of allCampaigns) {
          if (c.status === 'RUNNING') {
            await db.offer_campaigns.update(c.id, { status: 'PAUSED' });
          }
        }
        if (stuck.length > 0) {
          await loadData();
        }
      }

      const runningOrPaused = allCampaigns.find((c) => c.status === 'RUNNING' || c.status === 'PAUSED');
      if (runningOrPaused) {
        setActiveCampaignId(runningOrPaused.id);
        await refreshRecipients(runningOrPaused.id);
      } else if (allCampaigns.length > 0) {
        setActiveCampaignId(allCampaigns[0].id);
        await refreshRecipients(allCampaigns[0].id);
      }
      setLoading(false);
    })();
  }, []);

  // Register native listeners ONCE (uses activeCampaignIdRef so zero events are dropped)
  useEffect(() => {
    let sub1, sub2, sub3, subApp;

    (async () => {
      sub1 = await whatsappBridge.addListener('recipientStatus', async (ev) => {
        const { campaignId, recipientId, status, errorReason } = ev;
        if (!recipientId) return;
        await db.offer_recipients.update(Number(recipientId), {
          status,
          error_reason: errorReason || '',
          updated_at: new Date(),
        });
        if (status === 'SENT') {
          await incrementDailySent();
        }
        if (Number(campaignId) === Number(activeCampaignIdRef.current)) {
          await refreshRecipients(campaignId);
        }
      });

      sub2 = await whatsappBridge.addListener('campaignState', async (ev) => {
        const { campaignId, status, reason } = ev;
        const targetId = campaignId && campaignId > 0 ? Number(campaignId) : Number(activeCampaignIdRef.current);
        if (targetId && targetId > 0) {
          await db.offer_campaigns.update(targetId, { status });
        }
        if (status === 'HALTED_BY_WHATSAPP') {
          toast.error(reason || 'Campaign halted by WhatsApp warning!', { duration: 8000 });
          setCooldownSeconds(0);
        } else if (status === 'COMPLETED') {
          toast.success(reason || 'Campaign completed!', { duration: 5000 });
          setCooldownSeconds(0);
        } else if (status === 'PAUSED' && reason) {
          toast(reason, { icon: '⏸️', duration: 5000 });
        }
        await loadData();
        if (activeCampaignIdRef.current) {
          await refreshRecipients(activeCampaignIdRef.current);
        }
        await refreshDeviceStatus();
      });

      sub3 = await whatsappBridge.addListener('cooldownTick', (ev) => {
        setCooldownSeconds(ev?.secondsLeft || 0);
      });

      subApp = await CapApp.addListener('appStateChange', async ({ isActive }) => {
        if (!isActive) return;
        await refreshDeviceStatus();
        const rec = pendingManualRecipientRef.current;
        if (rec) {
          pendingManualRecipientRef.current = null;
          await markManualRecipientStatus(rec.id, 'SENT', 'Opened in WhatsApp', rec.campaign_id);
        }
      });
    })();

    return () => {
      sub1?.remove?.();
      sub2?.remove?.();
      sub3?.remove?.();
      subApp?.remove?.();
    };
  }, []);

  // Simple audience counts + exact list of who is excluded and why
  const audienceStats = useMemo(() => {
    const warmList = [];
    const allList = [];
    const skippedList = [];
    let skippedOptOut = 0;
    let skippedInvalidPhone = 0;
    let skippedCold = 0;

    const useWarmOnly = mode === 'AUTO' || audienceFilter === 'warm';

    for (const c of customers) {
      if (c.offers_opt_out) {
        skippedOptOut++;
        skippedList.push({ id: c.id, name: c.name || 'Customer', mobile: c.mobile || '-', reason: 'Opted out (STOP)' });
        continue;
      }
      const normalized = normalizeIndianPhone(c.mobile);
      if (!normalized) {
        skippedInvalidPhone++;
        skippedList.push({ id: c.id, name: c.name || 'Customer', mobile: c.mobile || '-', reason: 'Invalid Indian mobile number' });
        continue;
      }
      const entry = { ...c, phone_normalized: normalized, isWarm: !!c.has_prior_whatsapp_chat };
      allList.push(entry);
      if (entry.isWarm) {
        warmList.push(entry);
      } else if (useWarmOnly) {
        skippedCold++;
        skippedList.push({ id: c.id, name: c.name || 'Customer', mobile: c.mobile || '-', reason: 'Not warm yet (send bill on WhatsApp first)' });
      }
    }

    // Warm-first ordering
    allList.sort((a, b) => Number(b.isWarm) - Number(a.isWarm));
    const pickableList = mode === 'AUTO' ? warmList : allList;
    const selectedSet = new Set(selectedCustomerIds);
    const selectedList = pickableList.filter((c) => selectedSet.has(c.id));

    const eligible =
      audienceFilter === 'selected'
        ? selectedList
        : useWarmOnly
          ? warmList
          : allList;

    return {
      warmCount: warmList.length,
      allCount: allList.length,
      pickableList,
      selectedList,
      eligible,
      skippedOptOut,
      skippedInvalidPhone,
      skippedCold,
      skippedList,
    };
  }, [customers, mode, audienceFilter, selectedCustomerIds]);

  const handleModeChange = (nextMode) => {
    setMode(nextMode);
    if (nextMode === 'AUTO' && audienceFilter === 'selected' && selectedCustomerIds.length > 0) {
      const warmIds = new Set(
        customers.filter((c) => !!c.has_prior_whatsapp_chat && !c.offers_opt_out && normalizeIndianPhone(c.mobile)).map((c) => c.id)
      );
      const kept = selectedCustomerIds.filter((id) => warmIds.has(id));
      const removed = selectedCustomerIds.length - kept.length;
      if (removed > 0) {
        setSelectedCustomerIds(kept);
        toast(`Removed ${removed} non-warm customer(s) for safe Auto Send.`);
      }
    }
    if (nextMode === 'AUTO' && audienceFilter === 'all') {
      setAudienceFilter('warm');
    }
  };

  const daysSinceLastCampaign = useMemo(() => {
    const sent = campaigns.find((c) => c.status === 'COMPLETED' || c.status === 'RUNNING' || c.status === 'PAUSED');
    if (!sent) return null;
    return Math.floor((Date.now() - new Date(sent.created_at).getTime()) / (1000 * 60 * 60 * 24));
  }, [campaigns]);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => Number(c.id) === Number(activeCampaignId)) || null,
    [campaigns, activeCampaignId]
  );

  const manualCurrent = useMemo(
    () => activeRecipients.find((r) => r.status === 'PENDING') || null,
    [activeRecipients]
  );

  const handleToggleRisk = (val) => {
    setRiskAccepted(val);
    localStorage.setItem(RISK_STORAGE_KEY, val ? 'true' : 'false');
  };

  const clearSelectedImage = () => {
    setImagePreviewUrl('');
    setImageBase64('');
    setImageFileName('');
    setImageSizeBytes(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handlePickImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const prepared = await prepareOfferImage(file);
      setImagePreviewUrl(prepared.dataUrl);
      setImageBase64(prepared.base64);
      setImageFileName(prepared.fileName);
      setImageSizeBytes(prepared.sizeBytes);
      if (prepared.wasCompressed) {
        toast.success(`Photo optimized to ${formatFileSize(prepared.sizeBytes)}`);
      }
    } catch (err) {
      toast.error(err?.message || 'Could not load image');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCreateAndStart = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error('Please enter an offer title');
      return;
    }
    if (!/\{name\}/i.test(template)) {
      toast.error('Please include {name} in your message');
      return;
    }
    if (audienceStats.eligible.length === 0) {
      if (audienceFilter === 'selected') {
        toast.error('Please select at least 1 customer');
        setIsPickerOpen(true);
      } else {
        toast.error(
          mode === 'AUTO'
            ? 'No warm customers yet — send a bill on WhatsApp first or switch to Manual.'
            : 'No valid customers to send to.'
        );
      }
      return;
    }

    if (mode === 'AUTO') {
      const s = await refreshDeviceStatus();
      if (!s.isNative) {
        toast.error('Auto Send works inside the Android APK only');
        return;
      }
      if (!riskAccepted || !s.accessibilityEnabled) {
        toast.error('Finish the quick Setup first');
        setTab('setup');
        return;
      }
      if (dailySentToday >= DEFAULT_DAILY_CAP) {
        toast.error(`Daily limit (${DEFAULT_DAILY_CAP}/day) reached — try again tomorrow.`);
        return;
      }
    }

    setIsLaunching(true);
    try {
      let cachedFileName = '';
      if (imageBase64 && isNativeAndroid()) {
        cachedFileName = imageFileName || `offer_${Date.now()}.jpg`;
        await whatsappBridge.saveImageToCache(imageBase64, cachedFileName);
      }

      const campaignId = await db.offer_campaigns.add({
        title: title.trim(),
        message_template: template.trim(),
        image_uri: cachedFileName,
        whatsapp_package: whatsappPkg,
        mode,
        status: mode === 'AUTO' ? 'RUNNING' : 'PAUSED',
        min_delay_sec: AUTO_MIN_DELAY_SEC,
        max_delay_sec: AUTO_MAX_DELAY_SEC,
        daily_cap: DEFAULT_DAILY_CAP,
        created_at: new Date(),
      });

      const recipientRecords = audienceStats.eligible.map((c) => ({
        campaign_id: campaignId,
        customer_id: c.id,
        customer_name: c.name || 'Customer',
        phone_normalized: c.phone_normalized,
        message: buildOfferMessage(template, c.name, shopConfig.shopName),
        status: 'PENDING',
        error_reason: '',
        updated_at: new Date(),
      }));

      await db.offer_recipients.bulkAdd(recipientRecords);
      await loadData();
      setActiveCampaignId(campaignId);
      const savedRecipients = await refreshRecipients(campaignId);
      setTab('live');

      if (mode === 'AUTO') {
        const remaining = Math.max(0, DEFAULT_DAILY_CAP - dailySentToday);
        await whatsappBridge.startCampaign({
          campaignId,
          whatsappPackage: whatsappPkg,
          imageCacheFile: cachedFileName,
          minDelayMs: AUTO_MIN_DELAY_SEC * 1000,
          maxDelayMs: AUTO_MAX_DELAY_SEC * 1000,
          cooldownEvery: COOLDOWN_EVERY_DEFAULT,
          cooldownMinMs: COOLDOWN_MIN_MS,
          cooldownMaxMs: COOLDOWN_MAX_MS,
          remainingDailyCap: remaining,
          recipients: savedRecipients.map((r) => ({
            id: r.id,
            name: r.customer_name,
            phoneNormalized: r.phone_normalized,
            message: r.message,
          })),
        });
        toast.success('Auto Send started!');
      } else {
        toast.success('Queue ready! Tap Open in WhatsApp.');
      }
    } catch (err) {
      console.error(err);
      toast.error(err?.message || 'Failed to start campaign');
    } finally {
      setIsLaunching(false);
    }
  };

  const markManualRecipientStatus = async (recipientId, status, reason = '', cId = activeCampaignId) => {
    await db.offer_recipients.update(Number(recipientId), {
      status,
      error_reason: reason,
      updated_at: new Date(),
    });
    if (status === 'SENT') {
      await incrementDailySent();
    }
    const updated = await refreshRecipients(cId);
    if (!updated.some((r) => r.status === 'PENDING') && cId) {
      await db.offer_campaigns.update(Number(cId), { status: 'COMPLETED' });
      await loadData();
      toast.success('All done!');
    }
  };

  const handleSendManualCurrent = async (recipient) => {
    try {
      pendingManualRecipientRef.current = recipient;
      const res = await whatsappBridge.openManualChat({
        phone: recipient.phone_normalized,
        message: recipient.message,
        pkg: activeCampaign?.whatsapp_package || whatsappPkg,
        imageCacheFile: activeCampaign?.image_uri || null,
      });
      if (res?.imageMissing) {
        toast.error('Saved photo is missing (cache cleared) — opened text only.');
      }
    } catch (err) {
      pendingManualRecipientRef.current = null;
      toast.error(err?.message || 'Could not open WhatsApp');
    }
  };

  const handleResumeAuto = async () => {
    if (!activeCampaign) return;
    const s = await refreshDeviceStatus();
    if (s.isRunning && s.isPaused && Number(s.campaignId) === Number(activeCampaign.id)) {
      await whatsappBridge.resumeCampaign();
      await db.offer_campaigns.update(Number(activeCampaign.id), { status: 'RUNNING' });
      await loadData();
      return;
    }

    if (!s.isNative) {
      toast.error('Auto Send works inside the Android APK only');
      return;
    }
    if (!s.accessibilityEnabled || !riskAccepted) {
      setTab('setup');
      toast.error('Finish Setup first');
      return;
    }
    const pending = activeRecipients.filter((r) => r.status === 'PENDING');
    if (pending.length === 0) {
      toast('No pending customers left.');
      return;
    }
    const remaining = Math.max(0, DEFAULT_DAILY_CAP - dailySentToday);
    if (remaining <= 0) {
      toast.error(`Daily limit (${DEFAULT_DAILY_CAP}/day) reached — try again tomorrow.`);
      return;
    }
    try {
      await db.offer_campaigns.update(Number(activeCampaign.id), { status: 'RUNNING' });
      await whatsappBridge.startCampaign({
        campaignId: activeCampaign.id,
        whatsappPackage: activeCampaign.whatsapp_package,
        imageCacheFile: activeCampaign.image_uri || '',
        minDelayMs: AUTO_MIN_DELAY_SEC * 1000,
        maxDelayMs: AUTO_MAX_DELAY_SEC * 1000,
        cooldownEvery: COOLDOWN_EVERY_DEFAULT,
        cooldownMinMs: COOLDOWN_MIN_MS,
        cooldownMaxMs: COOLDOWN_MAX_MS,
        remainingDailyCap: remaining,
        recipients: pending.map((r) => ({
          id: r.id,
          name: r.customer_name,
          phoneNormalized: r.phone_normalized,
          message: r.message,
        })),
      });
      await loadData();
      await refreshDeviceStatus();
    } catch (err) {
      toast.error(err?.message || 'Failed to resume');
    }
  };

  const handleResolveReview = async (recipientId, status) => {
    await db.offer_recipients.update(Number(recipientId), {
      status,
      error_reason: status === 'SENT' ? 'Confirmed by owner' : 'Skipped after review',
      updated_at: new Date(),
    });
    if (status === 'SENT') await incrementDailySent();
    await refreshRecipients(activeCampaignId);
  };

  const handleDeleteCampaign = async () => {
    const id = confirmModalData.idToDelete;
    if (!id) return;
    if (deviceStatus.isRunning && Number(deviceStatus.campaignId) === Number(id)) {
      await whatsappBridge.stopCampaign();
    }
    const targetCampaign = campaigns.find((c) => Number(c.id) === Number(id));
    if (targetCampaign?.image_uri) {
      await whatsappBridge.deleteCachedImage(targetCampaign.image_uri);
    }
    await db.transaction('rw', db.offer_campaigns, db.offer_recipients, async () => {
      await db.offer_recipients.where({ campaign_id: Number(id) }).delete();
      await db.offer_campaigns.delete(Number(id));
    });
    if (Number(activeCampaignId) === Number(id)) {
      setActiveCampaignId(null);
      setActiveRecipients([]);
    }
    if (Number(historyModalCampaign?.id) === Number(id)) {
      setHistoryModalCampaign(null);
      setHistoryModalRecipients([]);
    }
    setConfirmModalData({ isOpen: false, idToDelete: null });
    await loadData();
    toast.success('Campaign deleted');
  };

  const sampleRecipient = audienceStats.eligible[0] || null;
  const sampleCustomer = sampleRecipient?.name || 'Rahul';
  const sampleInitial = sampleCustomer.trim().charAt(0).toUpperCase() || 'R';
  const livePreviewMessage = buildOfferMessage(template, sampleCustomer, shopConfig.shopName);
  const hasAutoStopFooter = livePreviewMessage.endsWith(STOP_FOOTER);
  const previewBody = hasAutoStopFooter
    ? livePreviewMessage.slice(0, livePreviewMessage.length - STOP_FOOTER.length).trimEnd()
    : livePreviewMessage;
  const previewTime = useMemo(
    () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
    []
  );
  const autoNeedsSetup = mode === 'AUTO' && (!deviceStatus.accessibilityEnabled || !riskAccepted);

  if (loading) return <div className="py-20"><LoadingSpinner /></div>;

  return (
    <div className="max-w-4xl mx-auto">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-light tracking-widest uppercase text-luxury-gold flex items-center gap-2.5">
            <HiOutlineSpeakerphone className="w-6 h-6" /> Offers
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Sent today: <strong className="text-[var(--text-primary)]">{dailySentToday}</strong> / {DEFAULT_DAILY_CAP}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'create', label: 'New' },
            { id: 'live', label: 'Queue' },
            { id: 'history', label: `History (${campaigns.length})` },
            { id: 'setup', label: 'Setup', icon: HiOutlineCog },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs uppercase tracking-wider font-medium border transition-colors cursor-pointer flex items-center gap-1 ${
                tab === t.id
                  ? 'bg-luxury-gold text-black border-luxury-gold'
                  : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)] hover:text-luxury-gold'
              }`}
            >
              {t.icon && <t.icon className="w-3.5 h-3.5" />}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* SETUP */}
      {tab === 'setup' && (
        <SetupWizard
          deviceStatus={deviceStatus}
          riskAccepted={riskAccepted}
          onToggleRiskAccepted={handleToggleRisk}
          onRefreshStatus={refreshDeviceStatus}
          onDone={() => setTab('create')}
        />
      )}

      {/* LIVE QUEUE */}
      {tab === 'live' && (
        <LiveCampaignView
          campaign={activeCampaign}
          recipients={activeRecipients}
          dailySentToday={dailySentToday}
          dailyCap={DEFAULT_DAILY_CAP}
          cooldownSeconds={cooldownSeconds}
          isNativeRunning={deviceStatus.isRunning}
          isNativePaused={deviceStatus.isPaused}
          manualCurrent={manualCurrent}
          onPauseAuto={async () => {
            await whatsappBridge.pauseCampaign();
            if (activeCampaign) {
              await db.offer_campaigns.update(Number(activeCampaign.id), { status: 'PAUSED' });
              await loadData();
            }
          }}
          onResumeAuto={handleResumeAuto}
          onStopAuto={async () => {
            await whatsappBridge.stopCampaign();
            if (activeCampaign) {
              await db.offer_campaigns.update(Number(activeCampaign.id), { status: 'STOPPED' });
              setCooldownSeconds(0);
              await loadData();
            }
          }}
          onSkipAuto={() => whatsappBridge.skipCurrent()}
          onSendManualCurrent={handleSendManualCurrent}
          onMarkManualStatus={markManualRecipientStatus}
          onResolveReview={handleResolveReview}
          onBackToCreate={() => setTab('create')}
        />
      )}

      {/* HISTORY */}
      {tab === 'history' && (
        <div className="glassmorphism rounded-2xl border border-[var(--border-color)] overflow-hidden">
          {campaigns.length === 0 ? (
            <div className="p-10 text-center text-[var(--text-muted)] text-sm">No offers sent yet.</div>
          ) : (
            <div className="divide-y divide-[var(--border-color)]">
              {campaigns.map((c) => {
                const st = campaignStats[Number(c.id)] || { total: 0, sent: 0, pending: 0, failed: 0 };
                const sentPct = st.total > 0 ? Math.round((st.sent / st.total) * 100) : 0;
                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenHistoryModal(c)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenHistoryModal(c);
                      }
                    }}
                    className="p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-[var(--bg-card-hover)] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm sm:text-base text-[var(--text-primary)] font-medium truncate">
                          {c.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wider font-semibold bg-luxury-gold/12 text-luxury-gold border border-luxury-gold/25">
                          {c.status.replace(/_/g, ' ')}
                        </span>
                      </div>

                      <div className="text-xs text-[var(--text-muted)] flex items-center gap-x-3 gap-y-1 flex-wrap">
                        <span className="flex items-center gap-1">
                          <HiOutlineClock className="w-3.5 h-3.5" />
                          {new Date(c.created_at).toLocaleDateString('en-IN')}
                        </span>
                        <span className="uppercase">{c.mode}</span>
                        {c.image_uri && (
                          <span className="inline-flex items-center gap-1 text-luxury-gold">
                            <HiOutlinePhotograph className="w-3.5 h-3.5" />
                            Photo
                          </span>
                        )}
                        <span className="tabular-nums text-[var(--text-secondary)]">
                          <strong className="text-emerald-400">{st.sent}</strong> / {st.total} sent
                        </span>
                      </div>

                      {st.total > 0 && (
                        <div className="w-full max-w-xs h-1.5 bg-[var(--input-bg)] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-luxury-gold rounded-full"
                            style={{ width: `${sentPct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="hidden sm:inline-flex text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                        View
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmModalData({ isOpen: true, idToDelete: c.id });
                        }}
                        className="p-2 rounded-lg border border-[var(--border-color)] text-[var(--text-muted)] hover:text-red-400 hover:border-red-500/30 transition-colors cursor-pointer"
                        title="Delete Offer"
                      >
                        <HiOutlineTrash className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SIMPLE SINGLE-COLUMN CREATE OFFER */}
      {tab === 'create' && (
        <form onSubmit={handleCreateAndStart} className="space-y-4">
          {daysSinceLastCampaign !== null && daysSinceLastCampaign < 30 && (
            <div className="px-4 py-3 rounded-xl bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-xs">
              Last offer was sent <strong>{daysSinceLastCampaign} day(s) ago</strong>. Best to wait 30+ days between offers.
            </div>
          )}

          {/* Step 1: Offer Title & Message */}
          <div className="glassmorphism rounded-xl p-5 border border-[var(--border-color)] space-y-4">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Offer name (e.g., Diwali Sale)"
              className="w-full bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg px-4 py-3 text-sm text-[var(--text-primary)] focus:border-luxury-gold focus:outline-none"
            />

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-xs uppercase tracking-wider text-[var(--text-muted)]">Message</span>
                <div className="flex gap-1.5">
                  {['{name}', '{shop_name}'].map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setTemplate((t) => `${t} ${tag}`)}
                      className="px-2 py-0.5 text-[10px] rounded bg-luxury-gold/10 text-luxury-gold border border-luxury-gold/30 cursor-pointer"
                    >
                      + {tag}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows="4"
                required
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                className="w-full bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg px-4 py-3 text-sm text-[var(--text-primary)] focus:border-luxury-gold focus:outline-none"
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Footer added automatically: <em>&ldquo;{STOP_FOOTER}&rdquo;</em>
              </p>
            </div>

            {/* Optional Gallery Photo */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center flex-wrap gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handlePickImage}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-luxury-gold text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer"
                >
                  <HiOutlinePhotograph className="w-4 h-4 text-luxury-gold" />
                  {imagePreviewUrl ? 'Change Photo' : 'Add Photo (Optional)'}
                </button>
                {imagePreviewUrl && (
                  <div className="flex items-center gap-2.5">
                    <img
                      src={imagePreviewUrl}
                      alt="Offer"
                      className="w-10 h-10 rounded object-contain bg-[var(--input-bg)] border border-[var(--border-color)]"
                    />
                    {imageSizeBytes > 0 && (
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatFileSize(imageSizeBytes)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={clearSelectedImage}
                      className="text-xs text-red-400 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                JPG, PNG, or WebP (max 2 MB)
              </p>
            </div>
          </div>

          {/* Step 2: Quick Choices (No technical settings) */}
          <div className="glassmorphism rounded-xl p-5 border border-[var(--border-color)] space-y-4">
            {/* App */}
            <div>
              <div className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-2">WhatsApp App</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'com.whatsapp', label: 'WhatsApp' },
                  { id: 'com.whatsapp.w4b', label: 'WhatsApp Business' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWhatsappPkg(opt.id)}
                    className={`py-2.5 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      whatsappPkg === opt.id
                        ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold'
                        : 'bg-[var(--input-bg)] border-[var(--border-color)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Mode */}
            <div>
              <div className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-2">Sending Mode</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleModeChange('MANUAL')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    mode === 'MANUAL'
                      ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold'
                      : 'bg-[var(--input-bg)] border-[var(--border-color)] text-[var(--text-secondary)]'
                  }`}
                >
                  Manual (Tap to Send)
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('AUTO')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    mode === 'AUTO'
                      ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold'
                      : 'bg-[var(--input-bg)] border-[var(--border-color)] text-[var(--text-secondary)]'
                  }`}
                >
                  Auto Send
                </button>
              </div>
              {autoNeedsSetup && (
                <div className="mt-2 p-2.5 rounded-lg bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-between gap-2 text-xs text-yellow-400">
                  <span>Quick one-time setup needed for Auto Send.</span>
                  <button
                    type="button"
                    onClick={() => setTab('setup')}
                    className="px-2.5 py-1 rounded bg-yellow-500/20 font-semibold uppercase tracking-wider cursor-pointer shrink-0"
                  >
                    Setup
                  </button>
                </div>
              )}
            </div>

            {/* Audience */}
            <div>
              <div className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-2">Send To</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setAudienceFilter('warm')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    audienceFilter === 'warm'
                      ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold'
                      : 'bg-[var(--input-bg)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                  }`}
                >
                  Warm ({audienceStats.warmCount})
                </button>
                <button
                  type="button"
                  disabled={mode === 'AUTO'}
                  onClick={() => setAudienceFilter('all')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-medium border transition-colors ${
                    mode === 'AUTO'
                      ? 'opacity-40 cursor-not-allowed bg-[var(--input-bg)] border-[var(--border-color)] text-[var(--text-muted)]'
                      : audienceFilter === 'all'
                        ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold cursor-pointer'
                        : 'bg-[var(--input-bg)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] cursor-pointer'
                  }`}
                >
                  All Customers ({audienceStats.allCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAudienceFilter('selected');
                    if (audienceStats.selectedList.length === 0) {
                      setIsPickerOpen(true);
                    }
                  }}
                  className={`py-2.5 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                    audienceFilter === 'selected'
                      ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold'
                      : 'bg-[var(--input-bg)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]'
                  }`}
                >
                  <HiOutlineUserGroup className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Pick Only{audienceStats.selectedList.length > 0 ? ` (${audienceStats.selectedList.length})` : ''}
                  </span>
                </button>
              </div>

              {/* Selected Customers Summary Bar */}
              {audienceFilter === 'selected' && (
                <div className="mt-3 p-3.5 rounded-xl bg-[var(--input-bg)] border border-luxury-gold/30 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {audienceStats.selectedList.length === 0
                        ? 'No customers selected yet'
                        : `${audienceStats.selectedList.length} ${audienceStats.selectedList.length === 1 ? 'customer' : 'customers'} selected`}
                      {mode === 'AUTO' && (
                        <span className="text-[11px] font-normal text-[var(--text-muted)]"> · warm only</span>
                      )}
                    </span>
                    <div className="flex items-center gap-3">
                      {audienceStats.selectedList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedCustomerIds([])}
                          className="text-[11px] text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsPickerOpen(true)}
                        className="px-3 py-1.5 rounded-lg bg-luxury-gold/15 border border-luxury-gold/40 text-luxury-gold text-[11px] font-semibold uppercase tracking-wider hover:bg-luxury-gold/25 transition-colors cursor-pointer"
                      >
                        {audienceStats.selectedList.length === 0 ? 'Choose Customers' : 'Edit List'}
                      </button>
                    </div>
                  </div>

                  {audienceStats.selectedList.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {audienceStats.selectedList.slice(0, 6).map((c) => (
                        <span
                          key={c.id}
                          className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border-color)] text-[11px] text-[var(--text-primary)]"
                        >
                          <span className="truncate max-w-[120px]">{c.name || 'Customer'}</span>
                          <button
                            type="button"
                            onClick={() => setSelectedCustomerIds((ids) => ids.filter((id) => id !== c.id))}
                            aria-label={`Remove ${c.name || 'customer'}`}
                            className="p-0.5 rounded-full text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                          >
                            <HiOutlineX className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                      {audienceStats.selectedList.length > 6 && (
                        <button
                          type="button"
                          onClick={() => setIsPickerOpen(true)}
                          className="px-2.5 py-1 rounded-full bg-luxury-gold/10 border border-luxury-gold/25 text-[11px] text-luxury-gold font-medium cursor-pointer"
                        >
                          +{audienceStats.selectedList.length - 6} more
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
              <p className="text-[11px] text-[var(--text-muted)] mt-2">
                Safe random gap (10–18s) &amp; breaks are handled automatically.
                {audienceStats.skippedList.length > 0 && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={() => setShowSkipped((s) => !s)}
                      className="text-yellow-400 underline cursor-pointer"
                    >
                      {audienceStats.skippedList.length} skipped (view why)
                    </button>
                  </>
                )}
              </p>
              {showSkipped && audienceStats.skippedList.length > 0 && (
                <div className="mt-2 p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] space-y-1.5 text-xs max-h-40 overflow-y-auto">
                  {audienceStats.skippedList.map((s) => (
                    <div key={s.id} className="flex justify-between gap-2">
                      <span className="text-[var(--text-primary)] truncate">
                        {s.name} <span className="text-[var(--text-muted)]">({s.mobile})</span>
                      </span>
                      <span className="text-yellow-400 shrink-0">{s.reason}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Step 3: Message Preview */}
          <div className="glassmorphism rounded-xl border border-[var(--border-color)] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-color)] bg-[var(--bg-card)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <HiOutlineEye className="w-4 h-4 text-luxury-gold shrink-0" />
                <span className="text-xs uppercase tracking-wider text-[var(--text-muted)] font-medium">
                  Message Preview
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-md bg-luxury-gold/10 border border-luxury-gold/30 text-[10px] uppercase tracking-wider text-luxury-gold font-medium shrink-0">
                {whatsappPkg === 'com.whatsapp.w4b' ? 'WhatsApp Business' : 'WhatsApp'}
              </span>
            </div>

            <div className="p-5 space-y-4">
              {/* Sample Recipient Context */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-luxury-gold/15 border border-luxury-gold/30 text-luxury-gold flex items-center justify-center text-sm font-semibold shrink-0">
                    {sampleInitial}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {sampleCustomer}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {sampleRecipient?.phone_normalized
                        ? `+${sampleRecipient.phone_normalized}`
                        : 'Sample customer preview'}
                    </div>
                  </div>
                </div>
                {title.trim() && (
                  <span className="px-2 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-color)] text-[10px] uppercase tracking-wider text-[var(--text-secondary)] truncate max-w-[160px]">
                    {title.trim()}
                  </span>
                )}
              </div>

              {/* Message Bubble */}
              <div className="rounded-xl rounded-tl-sm bg-[var(--input-bg)] border border-[var(--border-color)] border-l-2 border-l-luxury-gold/70 overflow-hidden shadow-[var(--shadow-card)]">
                {imagePreviewUrl && (
                  <div className="p-2 pb-0">
                    <img
                      src={imagePreviewUrl}
                      alt="Offer attachment preview"
                      className="w-full max-h-72 object-contain bg-[var(--bg-card)] rounded-lg border border-[var(--border-color)]"
                    />
                  </div>
                )}

                <div className="p-4">
                  <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed break-words">
                    {previewBody || <span className="text-[var(--text-muted)] italic">Type your message above to see a live preview...</span>}
                  </p>

                  {hasAutoStopFooter && (
                    <p className="text-[11px] text-[var(--text-muted)] mt-3 pt-2.5 border-t border-[var(--border-color)]">
                      {STOP_FOOTER}
                    </p>
                  )}

                  <div className="mt-2.5 flex items-center justify-end gap-1 text-[10px] text-[var(--text-faint)]">
                    <span>{previewTime}</span>
                    <span className="inline-flex items-center text-luxury-gold" aria-hidden="true">
                      <HiCheck className="w-3 h-3" />
                      <HiCheck className="w-3 h-3 -ml-1.5" />
                    </span>
                  </div>
                </div>
              </div>

              {/* Meta Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                <span>
                  {sampleRecipient
                    ? `Personalized using first eligible customer (${sampleCustomer}).`
                    : 'Using sample name — add valid customers to preview real data.'}
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  {imagePreviewUrl && (
                    <span className="inline-flex items-center gap-1 text-luxury-gold">
                      <HiOutlinePhotograph className="w-3.5 h-3.5" />
                      Photo attached
                    </span>
                  )}
                  <span className="tabular-nums">{livePreviewMessage.length} chars</span>
                </div>
              </div>
            </div>
          </div>

          {/* Primary Action */}
          <button
            type="submit"
            disabled={isLaunching}
            className="w-full py-4 rounded-xl bg-luxury-gold text-black font-bold text-sm uppercase tracking-widest hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <HiOutlinePlay className="w-5 h-5" />
            {isLaunching
              ? 'Starting...'
              : `${mode === 'AUTO' ? 'Start Auto Send' : 'Start Manual Queue'} (${audienceStats.eligible.length})`}
          </button>
        </form>
      )}

      <CustomerPickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        customers={audienceStats.pickableList}
        selectedIds={audienceStats.selectedList.map((c) => c.id)}
        onChangeSelectedIds={setSelectedCustomerIds}
        isAutoMode={mode === 'AUTO'}
      />

      <OfferHistoryModal
        campaign={historyModalCampaign}
        recipients={historyModalRecipients}
        isLoadingRecipients={isLoadingHistoryRecipients}
        onClose={() => setHistoryModalCampaign(null)}
        onOpenInQueue={async (c) => {
          setHistoryModalCampaign(null);
          setActiveCampaignId(c.id);
          await refreshRecipients(c.id);
          setTab('live');
        }}
        onDelete={(id) => setConfirmModalData({ isOpen: true, idToDelete: id })}
      />

      <ConfirmModal
        isOpen={confirmModalData.isOpen}
        onClose={() => setConfirmModalData({ isOpen: false, idToDelete: null })}
        onConfirm={handleDeleteCampaign}
        title="Delete Offer"
        message="Delete this offer and its queue history? If it is running, it will stop first."
      />
    </div>
  );
};

export default AdminOffers;
