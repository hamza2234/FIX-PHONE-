package com.fixphone.phonex.client;

import android.content.Context;
import android.content.SharedPreferences;

/** The bearer token lives in memory only; nothing sensitive is persisted. */
final class Session {

    private static final String PREFS = "phonex";
    private static final String KEY_SERVER = "server_url";

    static String token = "";
    static String baseUrl = "";
    static boolean demo = false;
    static String email = "";

    private Session() {
    }

    static void load(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        baseUrl = prefs.getString(KEY_SERVER, "");
    }

    static void saveServer(Context context, String url) {
        baseUrl = url;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_SERVER, url)
                .apply();
    }

    static void clear() {
        token = "";
        demo = false;
        email = "";
    }
}
