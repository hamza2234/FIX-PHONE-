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

    private Demo() {
    }

    private static RowAdapter.Row section(String id, String title, String subtitle) {
        return new RowAdapter.Row(RowAdapter.KIND_SECTION, id, title, subtitle, null);
    }

    private static RowAdapter.Row item(String id, String title, String subtitle) {
        return new RowAdapter.Row(RowAdapter.KIND_ITEM, id, title, subtitle, null);
    }

    private static RowAdapter.Row model(String id, String title, String subtitle) {
        return new RowAdapter.Row(RowAdapter.KIND_MODEL, id, title, subtitle, null);
    }

    private static RowAdapter.Row compat(String id, String title, String subtitle, String fit) {
        return new RowAdapter.Row(RowAdapter.KIND_COMPAT, id, title, subtitle, fit);
    }

    static List<RowAdapter.Row> sections() {
        List<RowAdapter.Row> rows = new ArrayList<>();
        rows.add(section("samsung", "سامسونج", "١٢٤ مخططاً • ٣٨ توافقاً"));
        rows.add(section("apple", "آيفون", "٩٦ مخططاً • ٢٧ توافقاً"));
        rows.add(section("xiaomi", "شاومي", "٧٨ مخططاً • ١٩ توافقاً"));
        rows.add(section("huawei", "هواوي", "٦٤ مخططاً • ١٤ توافقاً"));
        return rows;
    }

    static List<RowAdapter.Row> items(String sectionId) {
        List<RowAdapter.Row> rows = new ArrayList<>();
        if ("apple".equals(sectionId)) {
            rows.add(item("a1", "iPhone 11 — دائرة الشحن", "مخطط • 1.4 MB • تحديث 2026/03"));
            rows.add(item("a2", "iPhone 12 — مسار Face ID", "مخطط • 980 KB • تحديث 2026/02"));
            rows.add(item("a3", "iPhone X — خطأ 4013", "شرح مصوّر • 640 KB"));
        } else if ("xiaomi".equals(sectionId)) {
            rows.add(item("x1", "Redmi Note 9 — مسار الشاشة", "مخطط • 1.1 MB"));
            rows.add(item("x2", "Mi 11 — دائرة الصوت", "مخطط • 870 KB"));
        } else if ("huawei".equals(sectionId)) {
            rows.add(item("h1", "P30 Lite — شبكة الهاتف", "مخطط • 1.2 MB"));
            rows.add(item("h2", "Y9 — عدم الإقلاع", "شرح مصوّر • 520 KB"));
        } else {
            rows.add(item("s1", "A10 — مسار الطاقة", "مخطط • 1.2 MB • تحديث 2026/04"));
            rows.add(item("s2", "A20 — دائرة الشحن", "مخطط • 1.0 MB"));
            rows.add(item("s3", "S8 — إضاءة الشاشة", "مخطط • 760 KB"));
            rows.add(item("s4", "J7 — عدم الشحن", "شرح مصوّر • 480 KB"));
        }
        return rows;
    }

    static List<RowAdapter.Row> models() {
        List<RowAdapter.Row> rows = new ArrayList<>();
        rows.add(model("m1", "Samsung Galaxy A10", "سامسونج • 2019"));
        rows.add(model("m2", "Samsung Galaxy A20", "سامسونج • 2019"));
        rows.add(model("m3", "iPhone 11", "آبل • 2019"));
        rows.add(model("m4", "Redmi Note 9", "شاومي • 2020"));
        rows.add(model("m5", "Huawei P30 Lite", "هواوي • 2019"));
        return rows;
    }

    static List<RowAdapter.Row> compat(String modelId) {
        List<RowAdapter.Row> rows = new ArrayList<>();
        if ("m1".equals(modelId)) {
            rows.add(compat("c1", "شاشة A10 / A10s", "قطعة أصلية • SKU SM-A105F", "exact"));
            rows.add(compat("c2", "بطارية A10 / A20", "بديل معتمد • 3400mAh", "compatible"));
            rows.add(compat("c3", "كونكتور شحن A10", "يحتاج تعديل لسان", "requires_modification"));
        } else if ("m3".equals(modelId)) {
            rows.add(compat("c4", "شاشة iPhone 11", "قطعة أصلية • OEM", "exact"));
            rows.add(compat("c5", "بطارية iPhone 11 / 12", "سعة مختلفة", "requires_modification"));
        } else {
            rows.add(compat("c6", "كونكتور شحن", "متوافق مع عدة موديلات", "compatible"));
            rows.add(compat("c7", "بطارية", "قطعة أصلية", "exact"));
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
        trace.setColor(Color.parseColor("#0B3B8C"));
        trace.setStrokeWidth(5f);
        trace.setAntiAlias(true);
        canvas.drawLine(width * 0.12f, height * 0.28f, width * 0.45f, height * 0.28f, trace);
        canvas.drawLine(width * 0.45f, height * 0.28f, width * 0.45f, height * 0.55f, trace);
        canvas.drawLine(width * 0.45f, height * 0.55f, width * 0.78f, height * 0.55f, trace);
        canvas.drawLine(width * 0.12f, height * 0.28f, width * 0.12f, height * 0.72f, trace);
        canvas.drawLine(width * 0.12f, height * 0.72f, width * 0.34f, height * 0.72f, trace);

        Paint pad = new Paint();
        pad.setColor(Color.parseColor("#F59E0B"));
        pad.setAntiAlias(true);
        canvas.drawCircle(width * 0.12f, height * 0.28f, 10f, pad);
        canvas.drawCircle(width * 0.78f, height * 0.55f, 10f, pad);
        canvas.drawCircle(width * 0.34f, height * 0.72f, 10f, pad);

        Paint chip = new Paint();
        chip.setColor(Color.parseColor("#111827"));
        chip.setAntiAlias(true);
        canvas.drawRoundRect(width * 0.40f, height * 0.58f, width * 0.58f, height * 0.76f, 10f, 10f, chip);

        Paint label = new Paint();
        label.setColor(Color.parseColor("#0F172A"));
        label.setAntiAlias(true);
        label.setTextSize(height * 0.05f);
        label.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        canvas.drawText(title == null ? "مخطط تجريبي" : title, width * 0.06f, height * 0.12f, label);

        Paint note = new Paint();
        note.setColor(Color.parseColor("#6B7280"));
        note.setAntiAlias(true);
        note.setTextSize(height * 0.035f);
        canvas.drawText("نسخة تجريبية — بيانات وهمية", width * 0.06f, height * 0.95f, note);

        return bitmap;
    }
}
