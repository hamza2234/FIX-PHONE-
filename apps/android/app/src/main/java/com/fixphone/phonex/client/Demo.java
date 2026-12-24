package com.fixphone.phonex.client;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;

import java.util.ArrayList;
import java.util.List;

/** Bundled sample data so the app can be opened without a server. */
final class Demo {

    static final class Row {
        final String id;
        final String title;

        Row(String id, String title) {
            this.id = id;
            this.title = title;
        }
    }

    private Demo() {
    }

    static List<Row> sections() {
        List<Row> rows = new ArrayList<>();
        rows.add(new Row("samsung", "سامسونج"));
        rows.add(new Row("apple", "آيفون"));
        rows.add(new Row("xiaomi", "شاومي"));
        rows.add(new Row("huawei", "هواوي"));
        return rows;
    }

    static List<Row> items(String sectionId) {
        List<Row> rows = new ArrayList<>();
        if ("apple".equals(sectionId)) {
            rows.add(new Row("a1", "iPhone 11 — دائرة الشحن"));
            rows.add(new Row("a2", "iPhone 12 — مسار Face ID"));
            rows.add(new Row("a3", "iPhone X — خطأ 4013"));
        } else if ("xiaomi".equals(sectionId)) {
            rows.add(new Row("x1", "Redmi Note 9 — مسار الشاشة"));
            rows.add(new Row("x2", "Mi 11 — دائرة الصوت"));
        } else if ("huawei".equals(sectionId)) {
            rows.add(new Row("h1", "P30 Lite — شبكة الهاتف"));
            rows.add(new Row("h2", "Y9 — عدم الإقلاع"));
        } else {
            rows.add(new Row("s1", "A10 — مسار الطاقة"));
            rows.add(new Row("s2", "A20 — دائرة الشحن"));
            rows.add(new Row("s3", "S8 — إضاءة الشاشة"));
            rows.add(new Row("s4", "J7 — عدم الشحن"));
        }
        return rows;
    }

    static List<Row> models() {
        List<Row> rows = new ArrayList<>();
        rows.add(new Row("m1", "Samsung A10"));
        rows.add(new Row("m2", "Samsung A20"));
        rows.add(new Row("m3", "iPhone 11"));
        rows.add(new Row("m4", "Redmi Note 9"));
        rows.add(new Row("m5", "Huawei P30 Lite"));
        return rows;
    }

    static List<Row> compat(String modelId) {
        List<Row> rows = new ArrayList<>();
        if ("m1".equals(modelId)) {
            rows.add(new Row("c1", "شاشة A10 — exact"));
            rows.add(new Row("c2", "بطارية A10/A20 — compatible"));
            rows.add(new Row("c3", "كونكتور شحن A10 — exact"));
        } else if ("m3".equals(modelId)) {
            rows.add(new Row("c4", "شاشة iPhone 11 — exact"));
            rows.add(new Row("c5", "بطارية iPhone 11/12 — requires_modification"));
        } else {
            rows.add(new Row("c6", "كونكتور شحن — compatible"));
            rows.add(new Row("c7", "بطارية — exact"));
        }
        return rows;
    }

    /** Draws a placeholder schematic so the viewer has something to show. */
    static Bitmap schematic(Context context, String title, int width, int height) {
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.drawColor(Color.WHITE);

        Paint grid = new Paint();
        grid.setColor(Color.parseColor("#E6EAF0"));
        grid.setStrokeWidth(1f);
        for (int x = 0; x < width; x += 32) canvas.drawLine(x, 0, x, height, grid);
        for (int y = 0; y < height; y += 32) canvas.drawLine(0, y, width, y, grid);

        Paint trace = new Paint();
        trace.setColor(Color.parseColor("#1D4ED8"));
        trace.setStrokeWidth(4f);
        trace.setAntiAlias(true);
        canvas.drawLine(width * 0.12f, height * 0.28f, width * 0.45f, height * 0.28f, trace);
        canvas.drawLine(width * 0.45f, height * 0.28f, width * 0.45f, height * 0.55f, trace);
        canvas.drawLine(width * 0.45f, height * 0.55f, width * 0.78f, height * 0.55f, trace);
        canvas.drawLine(width * 0.12f, height * 0.28f, width * 0.12f, height * 0.72f, trace);

        Paint pad = new Paint();
        pad.setColor(Color.parseColor("#F59E0B"));
        canvas.drawCircle(width * 0.12f, height * 0.28f, 9f, pad);
        canvas.drawCircle(width * 0.78f, height * 0.55f, 9f, pad);
        canvas.drawCircle(width * 0.12f, height * 0.72f, 9f, pad);

        Paint chip = new Paint();
        chip.setColor(Color.parseColor("#111827"));
        chip.setAntiAlias(true);
        canvas.drawRoundRect(width * 0.40f, height * 0.58f, width * 0.58f, height * 0.74f, 8f, 8f, chip);

        Paint label = new Paint();
        label.setColor(Color.parseColor("#111827"));
        label.setAntiAlias(true);
        label.setTextSize(height * 0.045f);
        label.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        canvas.drawText(title == null ? "مخطط تجريبي" : title, width * 0.06f, height * 0.12f, label);

        Paint note = new Paint();
        note.setColor(Color.parseColor("#6B7280"));
        note.setAntiAlias(true);
        note.setTextSize(height * 0.035f);
        canvas.drawText("نسخة تجريبية — بيانات وهمية", width * 0.06f, height * 0.94f, note);

        return bitmap;
    }
}
