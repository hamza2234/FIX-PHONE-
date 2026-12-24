package com.fixphone.phonex.client;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.text.InputType;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

public class LoginActivity extends Activity {

    private EditText serverField;
    private EditText emailField;
    private EditText passwordField;
    private TextView statusView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Session.load(this);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(20);
        root.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText(getString(R.string.app_name));
        title.setTextSize(26);
        title.setPadding(0, 0, 0, dp(16));
        root.addView(title, matchWidth());

        serverField = new EditText(this);
        serverField.setHint(R.string.server_hint);
        serverField.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        serverField.setText(Session.baseUrl);
        serverField.setSingleLine(true);
        root.addView(serverField, matchWidth());

        emailField = new EditText(this);
        emailField.setHint(R.string.email_hint);
        emailField.setInputType(InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        emailField.setSingleLine(true);
        root.addView(emailField, matchWidth());

        passwordField = new EditText(this);
        passwordField.setHint(R.string.password_hint);
        passwordField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        passwordField.setSingleLine(true);
        root.addView(passwordField, matchWidth());

        Button login = new Button(this);
        login.setText(R.string.login);
        login.setOnClickListener(view -> signIn());
        root.addView(login, matchWidth());

        Button demo = new Button(this);
        demo.setText("عرض تجريبي بدون حساب");
        demo.setOnClickListener(view -> {
            Session.demo = true;
            Session.token = "demo";
            startActivity(new Intent(LoginActivity.this, CatalogActivity.class));
            finish();
        });
        root.addView(demo, matchWidth());

        TextView note = new TextView(this);
        note.setText("الوضع التجريبي يعرض شاشات التطبيق ببيانات وهمية دون اتصال بالخادم.");
        note.setPadding(0, dp(8), 0, 0);
        root.addView(note, matchWidth());

        statusView = new TextView(this);
        statusView.setPadding(0, dp(12), 0, 0);
        root.addView(statusView, matchWidth());

        setContentView(root);
    }

    private void signIn() {
        String url = serverField.getText().toString().trim();
        while (url.endsWith("/")) url = url.substring(0, url.length() - 1);
        final String base = url;
        final String email = emailField.getText().toString().trim();
        final String password = passwordField.getText().toString();

        if (!base.startsWith("https://")) {
            statusView.setText("يجب أن يبدأ عنوان الخادم بـ https://");
            return;
        }
        if (email.isEmpty() || password.isEmpty()) {
            statusView.setText("أدخل البريد وكلمة المرور");
            return;
        }

        Session.saveServer(this, base);
        final String deviceId = DeviceId.of(this);
        statusView.setText("جارٍ الدخول…");

        Api.run(
                () -> Api.signIn(base, email, password, deviceId),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String token) {
                        Session.token = token;
                        startActivity(new Intent(LoginActivity.this, CatalogActivity.class));
                        finish();
                    }

                    @Override
                    public void onFailure(String message) {
                        statusView.setText(message);
                    }
                });
    }

    private LinearLayout.LayoutParams matchWidth() {
        return new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density);
    }
}
