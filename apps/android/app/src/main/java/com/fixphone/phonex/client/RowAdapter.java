package com.fixphone.phonex.client;

import android.content.Context;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/** Rich list rows: section tiles, file rows, model rows and fit badges. */
final class RowAdapter extends BaseAdapter {

    static final int KIND_SECTION = 0;
    static final int KIND_ITEM = 1;
    static final int KIND_MODEL = 2;
    static final int KIND_COMPAT = 3;

    static final class Row {
        final int kind;
        final String id;
        final String title;
        final String subtitle;
        final String badge;

        Row(int kind, String id, String title, String subtitle, String badge) {
            this.kind = kind;
            this.id = id;
            this.title = title;
            this.subtitle = subtitle;
            this.badge = badge;
        }
    }

    private final Context context;
    private final List<Row> rows = new ArrayList<>();

    RowAdapter(Context context) {
        this.context = context;
    }

    void setRows(List<Row> next) {
        rows.clear();
        rows.addAll(next);
        notifyDataSetChanged();
    }

    List<Row> rows() {
        return rows;
    }

    @Override
    public int getCount() {
        return rows.size();
    }

    @Override
    public Row getItem(int position) {
        return rows.get(position);
    }

    @Override
    public long getItemId(int position) {
        return position;
    }

    @Override
    public View getView(int position, View recycled, ViewGroup parent) {
        Row row = rows.get(position);

        LinearLayout card = Ui.row(context);
        card.setBackground(Ui.round(context, Ui.color(context, R.color.surface), 16));
        card.setElevation(Ui.dp(context, 1));
        Ui.pad(card, context, 14, 12, 14, 12);
        card.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        TextView leading = Ui.text(context, leadingGlyph(row), 16, 0xFFFFFFFF, true);
        leading.setGravity(Gravity.CENTER);
        leading.setBackground(Ui.circle(context, leadingColor(row)));
        int size = Ui.dp(context, 40);
        leading.setLayoutParams(new LinearLayout.LayoutParams(size, size));
        card.addView(leading);

        LinearLayout texts = Ui.column(context);
        LinearLayout.LayoutParams textsParams = Ui.weightOne();
        textsParams.setMargins(Ui.dp(context, 12), 0, Ui.dp(context, 8), 0);
        texts.setLayoutParams(textsParams);

        TextView title = Ui.text(context, row.title, 15, Ui.color(context, R.color.text), true);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        texts.addView(title);

        if (row.subtitle != null && !row.subtitle.isEmpty()) {
            TextView subtitle = Ui.text(context, row.subtitle, 12.5f, Ui.color(context, R.color.muted), false);
            subtitle.setPadding(0, Ui.dp(context, 3), 0, 0);
            texts.addView(subtitle);
        }
        card.addView(texts);

        if (row.badge != null && !row.badge.isEmpty()) {
            TextView badge = Ui.text(context, badgeLabel(row.badge), 11.5f, badgeColor(row.badge), true);
            badge.setBackground(Ui.round(context, badgeBackground(row.badge), 9));
            Ui.pad(badge, context, 9, 4, 9, 4);
            card.addView(badge);
        }

        TextView chevron = Ui.text(context, "‹", 20, Ui.color(context, R.color.muted), false);
        chevron.setPadding(Ui.dp(context, 6), 0, 0, 0);
        card.addView(chevron);

        LinearLayout wrapper = Ui.column(context);
        wrapper.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        Ui.pad(wrapper, context, 12, 5, 12, 5);
        wrapper.addView(card);
        return wrapper;
    }

    private String leadingGlyph(Row row) {
        if (row.kind == RowAdapter.KIND_SECTION) {
            return row.title != null && !row.title.isEmpty()
                    ? row.title.substring(0, 1)
                    : "•";
        }
        if (row.kind == RowAdapter.KIND_ITEM) return "▤";
        if (row.kind == RowAdapter.KIND_MODEL) return "◈";
        return "◎";
    }

    private int leadingColor(Row row) {
        switch (row.kind) {
            case RowAdapter.KIND_SECTION:
                return Ui.color(context, R.color.brand);
            case RowAdapter.KIND_ITEM:
                return Ui.color(context, R.color.info);
            case RowAdapter.KIND_MODEL:
                return Ui.color(context, R.color.violet);
            default:
                return Ui.color(context, R.color.ok);
        }
    }

    private int badgeColor(String badge) {
        if ("exact".equals(badge)) return Ui.color(context, R.color.ok);
        if ("compatible".equals(badge)) return Ui.color(context, R.color.info);
        return Ui.color(context, R.color.warn);
    }

    private int badgeBackground(String badge) {
        if ("exact".equals(badge)) return 0xFFDCFCE7;
        if ("compatible".equals(badge)) return 0xFFDBEAFE;
        return 0xFFFEF3C7;
    }

    private String badgeLabel(String badge) {
        if ("exact".equals(badge)) return "مطابق";
        if ("compatible".equals(badge)) return "متوافق";
        if ("requires_modification".equals(badge)) return "بتعديل";
        return badge;
    }
}
