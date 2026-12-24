package com.fixphone.phonex.client;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import android.os.Handler;
import android.os.Looper;

/** Minimal HTTPS client: no storage credentials, no third-party SDKs. */
final class Api {

    interface Task<T> {
        T call() throws Exception;
    }

    interface Result<T> {
        void onSuccess(T value);

        void onFailure(String message);
    }

    static final class HttpError extends IOException {
        final int status;
        final String body;

        HttpError(int status, String body) {
            super("http " + status);
            this.status = status;
            this.body = body;
        }
    }

    private static final int TIMEOUT_MS = 20000;
    private static final ExecutorService IO = Executors.newFixedThreadPool(2);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private Api() {
    }

    static <T> void run(final Task<T> task, final Result<T> result) {
        IO.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    final T value = task.call();
                    MAIN.post(new Runnable() {
                        @Override
                        public void run() {
                            result.onSuccess(value);
                        }
                    });
                } catch (final Exception error) {
                    final String message = explain(error);
                    MAIN.post(new Runnable() {
                        @Override
                        public void run() {
                            result.onFailure(message);
                        }
                    });
                }
            }
        });
    }

    static String signIn(String baseUrl, String email, String password, String deviceId) throws Exception {
        JSONObject payload = new JSONObject();
        payload.put("email", email);
        payload.put("password", password);
        HttpURLConnection connection = open(baseUrl + "/api/auth/sign-in/email", "POST");
        connection.setRequestProperty("content-type", "application/json; charset=utf-8");
        connection.setRequestProperty("x-device-id", deviceId);
        connection.setDoOutput(true);
        try (OutputStream out = connection.getOutputStream()) {
            out.write(payload.toString().getBytes(StandardCharsets.UTF_8));
        }
        JSONObject body = new JSONObject(readText(connection));
        String token = body.optString("token", "");
        if (token.isEmpty()) throw new HttpError(401, "missing_token");
        return token;
    }

    static String getJson(String baseUrl, String path, String token) throws Exception {
        return readText(authorized(baseUrl, path, token));
    }

    static byte[] getBytes(String baseUrl, String path, String token) throws Exception {
        return readBytes(authorized(baseUrl, path, token));
    }

    private static HttpURLConnection authorized(String baseUrl, String path, String token) throws IOException {
        HttpURLConnection connection = open(baseUrl + path, "GET");
        connection.setRequestProperty("authorization", "Bearer " + token);
        return connection;
    }

    private static HttpURLConnection open(String url, String method) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("accept", "application/json");
        return connection;
    }

    private static String readText(HttpURLConnection connection) throws IOException {
        byte[] bytes = read(connection);
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static byte[] readBytes(HttpURLConnection connection) throws IOException {
        return read(connection);
    }

    private static byte[] read(HttpURLConnection connection) throws IOException {
        int status = connection.getResponseCode();
        InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        if (stream != null) {
            try (InputStream in = stream) {
                byte[] chunk = new byte[8192];
                int read;
                while ((read = in.read(chunk)) != -1) buffer.write(chunk, 0, read);
            }
        }
        byte[] bytes = buffer.toByteArray();
        if (status >= 200 && status < 300) return bytes;
        throw new HttpError(status, new String(bytes, StandardCharsets.UTF_8));
    }

    static String explain(Exception error) {
        if (!(error instanceof HttpError)) return "تعذّر الاتصال بالخادم";
        HttpError http = (HttpError) error;
        String reason = reason(http.body);
        switch (http.status) {
            case 401:
                return "بيانات الدخول غير صحيحة";
            case 403:
                if ("device_already_bound".equals(reason)) return "الحساب مرتبط بجهاز آخر — اطلب من المالك تحرير الجهاز";
                if ("not_entitled".equals(reason)) return "اشتراكك لا يغطي هذا القسم";
                return "الوصول مرفوض";
            case 404:
                return "العنصر غير موجود";
            case 429:
                return "تم بلوغ حد الاستخدام — حاول لاحقاً";
            default:
                return "خطأ من الخادم (" + http.status + ")";
        }
    }

    private static String reason(String body) {
        try {
            JSONObject json = new JSONObject(body);
            if (json.has("reason")) return json.optString("reason", "");
            if (json.has("error")) return json.optString("error", "");
            if (json.has("message")) return json.optString("message", "");
        } catch (Exception ignored) {
            // non-JSON error bodies carry no structured reason
        }
        return "";
    }
}
