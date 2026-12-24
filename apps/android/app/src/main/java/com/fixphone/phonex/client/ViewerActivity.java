package com.fixphone.phonex.client;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Bundle;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Content is decrypted server-side and kept in memory only; nothing is written to disk. */
public class ViewerActivity extends Activity {

    private TextView statusView;
    private ImageView imageView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String itemId = getIntent().getStringExtra("itemId");
        String title = getIntent().getStringExtra("title");

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (12 * getResources().getDisplayMetrics().density);
        root.setPadding(pad, pad, pad, pad);

        TextView heading = new TextView(this);
        heading.setText(title == null ? "" : title);
        root.addView(heading);

        statusView = new TextView(this);
        statusView.setText("جارٍ التحميل…");
        root.addView(statusView);

        imageView = new ImageView(this);
        imageView.setAdjustViewBounds(true);
        root.addView(imageView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        setContentView(root);

        if (Session.demo) {
            int width = 1080;
            int height = 720;
            imageView.setImageBitmap(Demo.schematic(this, title, width, height));
            statusView.setText("نسخة تجريبية — مخطط وهمي");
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
                            statusView.setText(
                                    "هذا الملف ليس صورة معروضة (" + (bytes.length / 1024) + " KB)");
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
                        imageView.setImageBitmap(bitmap);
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
