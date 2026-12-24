package com.fixphone.phonex.client;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/** Stable per-install identifier, hashed so the raw Android id never leaves the device. */
final class DeviceId {

    private static final String PREFS = "phonex";
    private static final String KEY = "device_id";

    private DeviceId() {
    }

    static String of(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String cached = prefs.getString(KEY, null);
        if (cached != null) return cached;
        String id = hash(context);
        prefs.edit().putString(KEY, id).apply();
        return id;
    }

    private static String hash(Context context) {
        try {
            String raw = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
            if (raw == null) raw = "unknown";
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] out = digest.digest((raw + "|" + context.getPackageName()).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < 16; i++) hex.append(String.format("%02x", out[i] & 0xff));
            return hex.toString();
        } catch (Exception error) {
            return "unknown-device";
        }
    }
}
