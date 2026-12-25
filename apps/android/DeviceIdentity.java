package com.fixphone.app;

import android.content.Context;
import android.provider.Settings;
import android.util.Base64;
import android.media.MediaDrm;
import android.media.MediaDrmException;
import java.io.ByteArrayOutputStream;
import java.security.MessageDigest;
import java.util.UUID;

/**
 * Stable phone identity that outlives uninstall and reinstall.
 * SSAID (ANDROID_ID) survives reinstall and only resets on a factory reset;
 * the Widevine id does the same independently. Together they are hashed so the
 * raw values never leave the phone and the JS layer only sees the digest.
 */
public final class DeviceIdentity {
    private DeviceIdentity() {}

    public static String stableId(Context ctx) {
        String ssaid = "";
        try {
            ssaid = Settings.Secure.getString(ctx.getContentResolver(), Settings.Secure.ANDROID_ID);
        } catch (Throwable ignored) {}
        String drm = "";
        MediaDrm md = null;
        try {
            md = new MediaDrm(new UUID(-0x121074568629b532L, -0x5c37d8232ae2de13L));
            byte[] id = md.getPropertyByteArray(MediaDrm.PROPERTY_DEVICE_UNIQUE_ID);
            drm = Base64.encodeToString(id, Base64.NO_WRAP);
        } catch (Throwable ignored) {
        } finally {
            if (md != null) { try { md.close(); } catch (Throwable ignored) {} }
        }
        return "fp1_" + sha256(ssaid + "|" + drm + "|" + ctx.getPackageName()).substring(0, 32);
    }

    private static String sha256(String value) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] out = md.digest(value.getBytes("UTF-8"));
            StringBuilder sb = new StringBuilder(out.length * 2);
            for (byte b : out) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(value.hashCode());
        }
    }
}
