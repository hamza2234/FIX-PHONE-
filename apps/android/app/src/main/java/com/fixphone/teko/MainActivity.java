package com.fixphone.teko;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.InputStream;

/**
 * The site is the app: this shell opens the live Worker URL, so every deploy
 * shows up on the phone without rebuilding the APK. The bundled copy under
 * assets/ is only the offline fallback.
 *
 * The phone's stable id travels in the URL (?dev=…), not over a JavaScript
 * bridge: the page needs it before its first API call, and the id survives an
 * uninstall so the same account and subscription come back. No bridge is
 * exposed, and all security decisions stay on the server.
 */
public class MainActivity extends Activity {

    private static final String LIVE = "https://fixphone-gate.hmzzhproxy29127.workers.dev/";
    private static final String FALLBACK_HOST = "app.fixphone.local";
    private static final int FILE_PICKER = 41;

    private WebView webView;
    private ValueCallback<Uri[]> pendingUpload;
    private boolean showingFallback;
    private String deviceId;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView.setWebContentsDebuggingEnabled(false);
        deviceId = DeviceId.of(this);

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setGeolocationEnabled(false);
        settings.setSaveFormData(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        // The web layer asks for this while a schematic is open, so the screen does
        // not sleep in the middle of a repair. It can only toggle that one flag.
        webView.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface
            public void keepAwake(final boolean on) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        webView.setKeepScreenOn(on);
                    }
                });
            }
        }, "FixPhone");

        CookieManager.getInstance().setAcceptCookie(true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                // Belt and braces: the URL carries the id, and the store keeps it
                // for every later request on the same origin.
                view.evaluateJavascript(
                    "try{localStorage.setItem('fp_device','" + deviceId + "')}catch(e){}", null);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && FALLBACK_HOST.equals(uri.getHost())) {
                    return assetResponse(uri.getPath());
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                if (FALLBACK_HOST.equals(uri.getHost())) return false;
                if (LIVE.startsWith(uri.getScheme() + "://" + uri.getHost())) return false;
                if ("https".equals(uri.getScheme())) {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                // Offline or the Worker is down: keep the app usable with the copy
                // shipped inside the APK, which still talks to the same server.
                if (request.isForMainFrame() && !showingFallback) openFallback();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                // A 5xx means the Worker could not answer, which is the same
                // situation as no connection but arrives without onReceivedError.
                if (request.isForMainFrame() && response.getStatusCode() >= 500 && !showingFallback) {
                    openFallback();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingUpload != null) pendingUpload.onReceiveValue(null);
                pendingUpload = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_PICKER);
                    return true;
                } catch (Exception denied) {
                    pendingUpload = null;
                    return false;
                }
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }
        });

        setContentView(webView, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (online()) openLive(); else openFallback();
    }

    /** A fresh query on every cold start, so an update is never hidden by the cache. */
    private void openLive() {
        showingFallback = false;
        webView.loadUrl(LIVE + "?v=" + System.currentTimeMillis() + "&dev=" + Uri.encode(deviceId));
    }

    /**
     * With no network the shell still has to feel like an installed app, so it opens
     * the bundled copy straight away instead of showing the browser's error page and
     * waiting for a failure. Search and schematics then explain that they need a
     * connection.
     */
    private void openFallback() {
        showingFallback = true;
        webView.loadUrl("https://" + FALLBACK_HOST + "/index.html?dev=" + Uri.encode(deviceId));
    }

    private boolean online() {
        ConnectivityManager manager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (manager == null) return true;
        if (Build.VERSION.SDK_INT >= 23) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(manager.getActiveNetwork());
            // INTERNET alone is true on a captive portal that answers nothing;
            // the app then shows a spinner instead of the offline copy.
            return caps != null
                    && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        }
        NetworkInfo info = manager.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Back online: swap the offline copy for the live site without a restart.
        if (webView == null) return;
        if (showingFallback) {
            if (online()) openLive();
            return;
        }
        // The page may have been left open since before the last deploy, so ask
        // it to compare its build with the one on the server and reload itself.
        webView.evaluateJavascript("window.fpCheckBuild&&window.fpCheckBuild()", null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != FILE_PICKER || pendingUpload == null) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                result = new Uri[count];
                for (int i = 0; i < count; i++) {
                    result[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                result = new Uri[] { data.getData() };
            }
        }
        pendingUpload.onReceiveValue(result);
        pendingUpload = null;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    private WebResourceResponse assetResponse(String path) {
        String file = path == null || path.isEmpty() || "/".equals(path) ? "/index.html" : path;
        String asset = file.startsWith("/") ? file.substring(1) : file;
        try {
            InputStream stream = getAssets().open(asset);
            return new WebResourceResponse(mimeOf(file), "utf-8", stream);
        } catch (Exception missing) {
            return null;
        }
    }

    private static String mimeOf(String file) {
        if (file.endsWith(".css")) return "text/css";
        if (file.endsWith(".js")) return "application/javascript";
        if (file.endsWith(".json")) return "application/json";
        if (file.endsWith(".png")) return "image/png";
        if (file.endsWith(".webp")) return "image/webp";
        if (file.endsWith(".svg")) return "image/svg+xml";
        return "text/html";
    }
}
