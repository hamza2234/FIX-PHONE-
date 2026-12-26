package com.fixphone.teko;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;

/**
 * Stable per-phone identifier, hashed so the raw Android id never leaves the
 * device. It survives uninstall and reinstall (the value is derived from
 * Settings.Secure.ANDROID_ID, scoped to the app's signing key) and changes only
 * on a factory reset, which is the limit of what an app can promise.
 *
 * This is what keeps a reinstalled app inside the same account: the server sees
 * the same device id, so the account and its subscription come back instead of
 * a fresh trial.
 */
final class DeviceId {

    private static final String PREFS = "fixphone";
    private static final String KEY = "device_id";

    private DeviceId() {
    }

    static String of(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String cached = prefs.getString(KEY, null);
        if (cached != null && !cached.isEmpty()) return cached;
        String id = hash(context);
        prefs.edit().putString(KEY, id).apply();
        return id;
    }

    private static String hash(Context context) {
        try {
            String raw = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
            // A device with no Android id must not share one id with every other
            // such device: one shared value would block every one of them.
            String seed = raw == null || raw.trim().isEmpty()
                ? "random|" + UUID.randomUUID()
                : raw + "|" + context.getPackageName();
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] out = digest.digest(seed.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < 16; i++) hex.append(String.format("%02x", out[i] & 0xff));
            return hex.toString();
        } catch (Exception error) {
            return UUID.randomUUID().toString();
        }
    }
}
