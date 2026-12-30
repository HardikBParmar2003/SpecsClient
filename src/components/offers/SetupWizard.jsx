import React from 'react';
import {
  HiOutlineCheckCircle,
  HiOutlineExclamationCircle,
  HiOutlineShieldCheck,
  HiOutlineExternalLink,
  HiOutlineRefresh,
} from 'react-icons/hi';
import { whatsappBridge } from '../../services/whatsappBridge';

const SetupWizard = ({
  deviceStatus,
  riskAccepted,
  onToggleRiskAccepted,
  onRefreshStatus,
  onDone,
}) => {
  const isAndroid13Plus = (deviceStatus?.sdkInt || 0) >= 33;
  const mfg = (deviceStatus?.manufacturer || '').toLowerCase();
  const isXiaomi = /xiaomi|redmi|poco/.test(mfg);
  const isOppoVivo = /vivo|iqoo|oppo|realme|oneplus/.test(mfg);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
          <h2 className="text-lg uppercase tracking-widest text-luxury-gold font-medium">
            Auto-Send Setup Wizard
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Required once per phone for Auto Send mode. Manual Queue works without these steps.
          </p>
        </div>
        <button
          onClick={onRefreshStatus}
          className="px-3 py-2 text-xs uppercase tracking-widest rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-luxury-gold hover:border-luxury-gold transition-colors flex items-center gap-2 cursor-pointer w-fit"
        >
          <HiOutlineRefresh className="w-4 h-4" /> Refresh Status
        </button>
      </div>

      {!deviceStatus?.isNative && (
        <div className="p-4 rounded-xl bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-sm">
          You are viewing this in a web browser. Auto-send setup and Accessibility controls work inside the Android APK. Manual Queue and Poster Share still work here for preview.
        </div>
      )}

      {/* Step 1: Accessibility Service */}
      <div className="glassmorphism rounded-xl p-5 border border-[var(--border-color)]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {deviceStatus?.accessibilityEnabled ? (
              <HiOutlineCheckCircle className="w-6 h-6 text-green-400 shrink-0 mt-0.5" />
            ) : (
              <HiOutlineExclamationCircle className="w-6 h-6 text-yellow-400 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                1. Enable Accessibility Service
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Status:{' '}
                <span className={deviceStatus?.accessibilityEnabled ? 'text-green-400 font-semibold' : 'text-yellow-400 font-semibold'}>
                  {deviceStatus?.accessibilityEnabled ? 'Enabled' : 'Not Enabled'}
                </span>
              </p>
              <p className="text-xs text-[var(--text-secondary)] mt-2">
                Find <strong>FourSpecs</strong> under Downloaded Apps / Installed Services and turn it ON.
                The service stays completely idle unless an offer campaign is actively running.
              </p>
            </div>
          </div>
          <button
            onClick={() => whatsappBridge.openAccessibilitySettings()}
            className="shrink-0 px-3 py-2 rounded-lg bg-luxury-gold text-black text-xs font-semibold uppercase tracking-wider hover:opacity-90 transition-opacity flex items-center gap-1 cursor-pointer"
          >
            Open <HiOutlineExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Step 2: Android 13+ Restricted Settings */}
      <div className={`glassmorphism rounded-xl p-5 border ${isAndroid13Plus ? 'border-luxury-gold/40' : 'border-[var(--border-color)]'}`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)] uppercase tracking-wider">
              2. Android 13+ &ldquo;Restricted Setting&rdquo; Guide
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Sideloaded APKs show Accessibility greyed out until you allow restricted settings:
            </p>
            <ol className="list-decimal list-inside text-xs text-[var(--text-secondary)] mt-3 space-y-1.5">
              <li>Tap <strong>App Info</strong> on the right.</li>
              <li>Tap the <strong>⋮ (3 dots)</strong> at the top-right corner.</li>
              <li>Tap <strong>Allow restricted settings</strong> and confirm your PIN / fingerprint.</li>
              <li>Go back to Step 1 and enable <strong>FourSpecs</strong>.</li>
            </ol>
          </div>
          <button
            onClick={() => whatsappBridge.openAppInfo()}
            className="shrink-0 px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-luxury-gold hover:text-luxury-gold text-xs font-semibold uppercase tracking-wider transition-colors flex items-center gap-1 cursor-pointer"
          >
            App Info <HiOutlineExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Step 3: Notifications + Battery / OEM */}
      <div className="glassmorphism rounded-xl p-5 border border-[var(--border-color)] space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {deviceStatus?.notificationsEnabled ? (
              <HiOutlineCheckCircle className="w-6 h-6 text-green-400 shrink-0 mt-0.5" />
            ) : (
              <HiOutlineExclamationCircle className="w-6 h-6 text-yellow-400 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                3. Notifications &amp; Battery Optimization
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Notifications show live progress and alert you immediately if WhatsApp shows a warning.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            {!deviceStatus?.notificationsEnabled && (
              <button
                onClick={async () => {
                  await whatsappBridge.requestNotificationPermission();
                  onRefreshStatus();
                }}
                className="px-3 py-2 rounded-lg border border-luxury-gold text-luxury-gold text-xs font-semibold uppercase tracking-wider hover:bg-luxury-gold/10 cursor-pointer"
              >
                Allow Alerts
              </button>
            )}
            <button
              onClick={() => whatsappBridge.openBatterySettings()}
              className="px-3 py-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-luxury-gold hover:text-luxury-gold text-xs font-semibold uppercase tracking-wider cursor-pointer"
            >
              Battery
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className={`p-3 rounded-lg border ${isXiaomi ? 'bg-luxury-gold/10 border-luxury-gold/40' : 'bg-[var(--bg-card)] border-[var(--border-color)]'}`}>
            <div className="font-semibold text-[var(--text-primary)] mb-1">
              Xiaomi / Redmi / POCO {isXiaomi && <span className="text-luxury-gold">(Detected)</span>}
            </div>
            <ul className="list-disc list-inside text-[var(--text-secondary)] space-y-1">
              <li>Battery saver → <strong>No restrictions</strong></li>
              <li>Enable <strong>Autostart</strong></li>
              <li>Enable <strong>Display pop-up windows while running in background</strong></li>
            </ul>
          </div>
          <div className={`p-3 rounded-lg border ${isOppoVivo ? 'bg-luxury-gold/10 border-luxury-gold/40' : 'bg-[var(--bg-card)] border-[var(--border-color)]'}`}>
            <div className="font-semibold text-[var(--text-primary)] mb-1">
              Vivo / iQOO / Oppo / Realme {isOppoVivo && <span className="text-luxury-gold">(Detected)</span>}
            </div>
            <ul className="list-disc list-inside text-[var(--text-secondary)] space-y-1">
              <li>Battery → <strong>Unrestricted / Allow background activity</strong></li>
              <li>Enable <strong>Autostart / Associated launch</strong></li>
              <li>Keep the screen unlocked while the campaign runs</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Step 4: Risk Acknowledgement */}
      <div className="glassmorphism rounded-xl p-5 border border-red-500/30 bg-red-500/5 space-y-3">
        <div className="flex items-start gap-3">
          <HiOutlineShieldCheck className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
          <div className="text-xs text-[var(--text-secondary)] space-y-1.5">
            <div className="text-sm font-semibold text-red-400 uppercase tracking-wider">
              Important Ban-Risk Notice
            </div>
            <p>
              Automated WhatsApp sending is against WhatsApp&rsquo;s Terms of Service. We keep risk low by
              messaging <strong>warm billed customers only</strong>, using <strong>randomized delays</strong>,
              <strong> cooldown breaks</strong>, a <strong>daily cap</strong>, and the <strong>STOP footer</strong> —
              but risk is never zero.
            </p>
            <p>
              Recommended: send offers only <strong>3–4 times per year</strong> (e.g., Diwali, New Year),
              ask customers to reply <strong>OK</strong> at billing, and stop immediately if WhatsApp shows any warning.
            </p>
          </div>
        </div>

        <label className="flex items-center gap-3 pt-2 cursor-pointer">
          <input
            type="checkbox"
            checked={riskAccepted}
            onChange={(e) => onToggleRiskAccepted(e.target.checked)}
            className="w-4 h-4 accent-[#d4af37]"
          />
          <span className="text-xs font-medium text-[var(--text-primary)]">
            I understand the risk and agree to use Auto Send responsibly for my warm shop customers only.
          </span>
        </label>
      </div>

      <div className="flex justify-end">
        <button
          onClick={onDone}
          className="px-6 py-2.5 rounded-lg bg-luxury-gold text-black text-xs font-semibold uppercase tracking-widest hover:opacity-90 transition-opacity cursor-pointer"
        >
          Back to Create Offer
        </button>
      </div>
    </div>
  );
};

export default SetupWizard;
