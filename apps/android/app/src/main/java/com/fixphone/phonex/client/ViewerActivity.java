package com.fixphone.phonex.client;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Content is decrypted server-side and kept in memory only; nothing is written to disk. */
public class ViewerActivity extends Activity {

    private ZoomImageView imageView;
    private TextView statusView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String itemId = getIntent().getStringExtra("itemId");
        String title = getIntent().getStringExtra("title");

        LinearLayout root = Ui.column(this);
        root.setBackgroundColor(Ui.color(this, R.color.viewer_bg));

        LinearLayout header = Ui.row(this);
        header.setBackgroundColor(Ui.color(this, R.color.brand));
        Ui.pad(header, this, 12, 12, 12, 12);

        TextView back = Ui.text(this, "‹", 26, 0xFFFFFFFF, true);
        back.setPadding(0, 0, Ui.dp(this, 10), 0);
        back.setOnClickListener(view -> finish());
        header.addView(back);

        TextView heading = Ui.text(this, TextUtils.isEmpty(title) ? "المخطط" : title, 14.5f, 0xFFFFFFFF, true);
        heading.setSingleLine(true);
        heading.setEllipsize(TextUtils.TruncateAt.END);
        header.addView(heading, Ui.weightOne());

        TextView fit = Ui.text(this, "ملاءمة", 12, 0xFFDBEAFE, true);
        fit.setBackground(Ui.round(this, 0x33FFFFFF, 9));
        Ui.pad(fit, this, 10, 5, 10, 5);
        fit.setOnClickListener(view -> imageView.fitToView());
        header.addView(fit);
        root.addView(header, Ui.matchWrap());

        FrameLayout canvas = new FrameLayout(this);
        canvas.setBackgroundColor(Ui.color(this, R.color.viewer_bg));

        imageView = new ZoomImageView(this);
        canvas.addView(imageView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        statusView = Ui.text(this, "جارٍ التحميل…", 13, 0xFF94A3B8, false);
        statusView.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams statusParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusParams.gravity = Gravity.CENTER;
        canvas.addView(statusView, statusParams);

        root.addView(canvas, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        TextView hint = Ui.text(this, "اسحب للتحريك • إصبعان للتكبير", 11, 0xFF94A3B8, false);
        hint.setGravity(Gravity.CENTER);
        hint.setBackgroundColor(Ui.color(this, R.color.brand_dark));
        Ui.pad(hint, this, 8, 8, 8, 8);
        root.addView(hint, Ui.matchWrap());

        setContentView(root);

        if (Session.demo) {
            imageView.showBitmap(Demo.schematic(this, title, 1080, 720));
            statusView.setText("");
            return;
        }

        if (itemId == null || Session.token.isEmpty()) {
            statusView.setText("جلسة غير صالحة");
            return;
        }

        Api.run(
                () -> Api.getBytes(Session.baseUrl, "/v1/media/" + itemId, Session.token),
                new Api.Result<byte[]>() {
                    @Override
                    public void onSuccess(byte[] bytes) {
                        BitmapFactory.Options bounds = new BitmapFactory.Options();
                        bounds.inJustDecodeBounds = true;
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                            statusView.setText("هذا الملف ليس صورة معروضة ("
                                    + (bytes.length / 1024) + " KB)");
                            return;
                        }
                        BitmapFactory.Options options = new BitmapFactory.Options();
                        options.inSampleSize = sampleSize(bounds.outWidth, bounds.outHeight);
                        Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
                        if (bitmap == null) {
                            statusView.setText("تعذّر عرض الصورة");
                            return;
                        }
                        statusView.setText("");
                        imageView.showBitmap(bitmap);
                    }

                    @Override
                    public void onFailure(String message) {
                        statusView.setText(message);
                    }
                });
    }

    private int sampleSize(int width, int height) {
        int size = 1;
        while (width / size > 2048 || height / size > 2048) size *= 2;
        return size;
    }
}
