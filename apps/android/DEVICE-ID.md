# Stable phone identity for the APK shell

`DeviceIdentity.stableId(context)` returns a digest that survives **uninstall and
reinstall**. It changes only on a factory reset, which is the limit of what any
Android app can promise.

## Wiring into the WebView shell

```java
WebView web = findViewById(R.id.web);
String deviceId = DeviceIdentity.stableId(this);
web.getSettings().setJavaScriptEnabled(true);
web.addJavascriptInterface(new Object() {
    @JavascriptInterface public String get() { return deviceId; }
}, "FixPhoneDevice");

web.loadUrl("https://fixphone-gate.hmzzhproxy29127.workers.dev/");
web.evaluateJavascript(
    "try{localStorage.setItem('fp_device', FixPhoneDevice.get());}catch(e){}", null);
```

The web app already reads `localStorage["fp_device"]` and sends it as
`x-device-id`, so nothing else changes: a reinstalled app presents the same
identity, login keeps working, and creating a second account on that phone stays
blocked with the support message.

## Why this is only half the wall

A digest computed on the phone can still be sent by anyone with curl. The half
that closes that is **Play Integrity**: request a token, send it with sign-up and
sign-in, and verify it in the Worker against Google's endpoint. Without it, a
determined user can invent identities; with it, requests must come from your real
APK on an unmodified device.
