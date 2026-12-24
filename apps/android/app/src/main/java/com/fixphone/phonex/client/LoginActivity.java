package com.fixphone.phonex.client;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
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

        LinearLayout root = Ui.column(this);
        root.setBackgroundColor(Ui.color(this, R.color.bg));

        LinearLayout hero = Ui.column(this);
        hero.setBackgroundColor(Ui.color(this, R.color.brand));
        Ui.pad(hero, this, 22, 30, 22, 30);

        TextView logo = Ui.text(this, "ف", 26, 0xFFFFFFFF, true);
        logo.setGravity(Gravity.CENTER);
        logo.setBackground(Ui.round(this, 0x33FFFFFF, 18));
        int logoSize = Ui.dp(this, 56);
        logo.setLayoutParams(new LinearLayout.LayoutParams(logoSize, logoSize));
        hero.addView(logo);

        TextView title = Ui.text(this, "فكس فون", 26, 0xFFFFFFFF, true);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        title.setPadding(0, Ui.dp(this, 14), 0, 0);
        hero.addView(title);

        TextView subtitle = Ui.text(this, "مكتبة مخططات وتوافقات صيانة الهواتف", 13, 0xCCFFFFFF, false);
        subtitle.setPadding(0, Ui.dp(this, 4), 0, 0);
        hero.addView(subtitle);
        root.addView(hero, Ui.matchWrap());

        LinearLayout body = Ui.column(this);
        Ui.pad(body, this, 18, 20, 18, 20);
        body.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        Button demo = new Button(this);
        demo.setText("فتح النسخة التجريبية");
        demo.setAllCaps(false);
        demo.setTextSize(16);
        demo.setTextColor(0xFFFFFFFF);
        demo.setBackground(Ui.round(this, Ui.color(this, R.color.brand), 14));
        demo.setPadding(0, Ui.dp(this, 14), 0, Ui.dp(this, 14));
        demo.setOnClickListener(view -> openDemo());
        body.addView(demo, Ui.matchWrap());

        TextView demoNote = Ui.text(this,
                "تتصفح الشاشات والمخططات ببيانات وهمية دون حساب أو إنترنت.",
                12.5f, Ui.color(this, R.color.muted), false);
        demoNote.setGravity(Gravity.CENTER);
        demoNote.setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 22));
        body.addView(demoNote, Ui.matchWrap());

        TextView or = Ui.text(this, "أو الدخول بحساب الفني", 12.5f, Ui.color(this, R.color.muted), true);
        or.setGravity(Gravity.CENTER);
        or.setPadding(0, 0, 0, Ui.dp(this, 10));
        body.addView(or, Ui.matchWrap());

        LinearLayout panel = Ui.column(this);
        panel.setBackground(Ui.round(this, Ui.color(this, R.color.surface), 18));
        Ui.pad(panel, this, 16, 16, 16, 16);
        panel.setElevation(Ui.dp(this, 1));

        serverField = field("عنوان الخادم https://…", InputType.TYPE_TEXT_VARIATION_URI);
        serverField.setText(Session.baseUrl);
        panel.addView(serverField, Ui.matchWrap());

        emailField = field("البريد الإلكتروني", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        panel.addView(emailField, Ui.matchWrap());

        passwordField = field("كلمة المرور",
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        panel.addView(passwordField, Ui.matchWrap());

        Button login = new Button(this);
        login.setText("دخول");
        login.setAllCaps(false);
        login.setTextSize(15);
        login.setTextColor(0xFFFFFFFF);
        login.setBackground(Ui.round(this, Ui.color(this, R.color.brand_dark), 12));
        login.setPadding(0, Ui.dp(this, 12), 0, Ui.dp(this, 12));
        login.setOnClickListener(view -> signIn());
        panel.addView(login, Ui.matchWrap());

        body.addView(panel, Ui.matchWrap());

        statusView = Ui.text(this, "", 13, Ui.color(this, R.color.warn), false);
        statusView.setGravity(Gravity.CENTER);
        statusView.setPadding(0, Ui.dp(this, 14), 0, 0);
        body.addView(statusView, Ui.matchWrap());

        root.addView(body);
        setContentView(root);
    }

    private EditText field(String hint, int inputType) {
        EditText field = new EditText(this);
        field.setHint(hint);
        field.setHintTextColor(Ui.color(this, R.color.muted));
        field.setTextSize(14.5f);
        field.setSingleLine(true);
        field.setInputType(inputType);
        field.setBackground(Ui.roundStroke(this,
                Ui.color(this, R.color.surface), Ui.color(this, R.color.border), 12));
        field.setPadding(Ui.dp(this, 14), Ui.dp(this, 10), Ui.dp(this, 14), Ui.dp(this, 10));
        LinearLayout.LayoutParams params = Ui.matchWrap();
        params.setMargins(0, 0, 0, Ui.dp(this, 10));
        field.setLayoutParams(params);
        return field;
    }

    private void openDemo() {
        Session.demo = true;
        Session.token = "demo";
        Session.email = "زائر";
        startActivity(new Intent(this, CatalogActivity.class));
        finish();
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
        statusView.setTextColor(Ui.color(this, R.color.muted));
        statusView.setText("جارٍ الدخول…");

        Api.run(
                () -> Api.signIn(base, email, password, deviceId),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String token) {
                        Session.token = token;
                        Session.email = email;
                        Session.demo = false;
                        startActivity(new Intent(LoginActivity.this, CatalogActivity.class));
                        finish();
                    }

                    @Override
                    public void onFailure(String message) {
                        statusView.setTextColor(Ui.color(LoginActivity.this, R.color.warn));
                        statusView.setText(message);
                    }
                });
    }
}
