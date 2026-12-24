package com.fixphone.phonex.client;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;

public class CatalogActivity extends Activity {

    private static final int MODE_SECTIONS = 0;
    private static final int MODE_ITEMS = 1;
    private static final int MODE_MODELS = 2;
    private static final int MODE_COMPAT = 3;
    private static final int MODE_ACCOUNT = 4;

    private RowAdapter adapter;
    private TextView headerSubtitle;
    private TextView statusView;
    private EditText searchField;
    private final TextView[] tabLabels = new TextView[3];
    private int mode = MODE_SECTIONS;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Session.token.isEmpty()) {
            startActivity(new Intent(this, LoginActivity.class));
            finish();
            return;
        }

        LinearLayout root = Ui.column(this);
        root.setBackgroundColor(Ui.color(this, R.color.bg));
        root.addView(header(), Ui.matchWrap());
        root.addView(searchBar(), Ui.matchWrap());

        statusView = Ui.text(this, "", 12.5f, Ui.color(this, R.color.muted), false);
        statusView.setGravity(Gravity.CENTER);
        statusView.setPadding(0, Ui.dp(this, 8), 0, 0);
        root.addView(statusView, Ui.matchWrap());

        ListView list = new ListView(this);
        list.setDivider(null);
        list.setDividerHeight(0);
        list.setClipToPadding(false);
        list.setPadding(0, Ui.dp(this, 4), 0, Ui.dp(this, 8));
        adapter = new RowAdapter(this);
        list.setAdapter(adapter);
        list.setOnItemClickListener((parent, view, position, id) -> onRow(position));
        root.addView(list, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        root.addView(nav(), Ui.matchWrap());
        setContentView(root);

        selectTab(0);
        loadSections();
    }

    private LinearLayout header() {
        LinearLayout header = Ui.column(this);
        header.setBackgroundColor(Ui.color(this, R.color.brand));
        Ui.pad(header, this, 18, 18, 18, 16);

        LinearLayout top = Ui.row(this);
        TextView brand = Ui.text(this, "فكس فون", 20, 0xFFFFFFFF, true);
        brand.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        top.addView(brand, Ui.weightOne());

        if (Session.demo) {
            TextView chip = Ui.text(this, "تجريبي", 11.5f, 0xFFFFFFFF, true);
            chip.setBackground(Ui.round(this, 0x33FFFFFF, 9));
            Ui.pad(chip, this, 9, 4, 9, 4);
            top.addView(chip);
        }
        header.addView(top);

        headerSubtitle = Ui.text(this, "الأقسام", 13, 0xCCFFFFFF, false);
        headerSubtitle.setPadding(0, Ui.dp(this, 3), 0, 0);
        header.addView(headerSubtitle);
        return header;
    }

    private LinearLayout searchBar() {
        LinearLayout wrapper = Ui.column(this);
        Ui.pad(wrapper, this, 16, 12, 16, 0);

        searchField = new EditText(this);
        searchField.setHint("ابحث عن موديل…");
        searchField.setHintTextColor(Ui.color(this, R.color.muted));
        searchField.setTextSize(14);
        searchField.setSingleLine(true);
        searchField.setBackground(Ui.roundStroke(this,
                Ui.color(this, R.color.surface), Ui.color(this, R.color.border), 12));
        searchField.setPadding(Ui.dp(this, 14), Ui.dp(this, 9), Ui.dp(this, 14), Ui.dp(this, 9));
        searchField.setVisibility(EditText.GONE);
        searchField.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence text, int start, int count, int after) {
                // no-op
            }

            @Override
            public void onTextChanged(CharSequence text, int start, int before, int count) {
                // no-op
            }

            @Override
            public void afterTextChanged(Editable editable) {
                if (mode == MODE_MODELS) loadModels(editable.toString().trim());
            }
        });
        wrapper.addView(searchField, Ui.matchWrap());
        return wrapper;
    }

    private LinearLayout nav() {
        LinearLayout nav = Ui.row(this);
        nav.setBackgroundColor(Ui.color(this, R.color.surface));
        nav.setElevation(Ui.dp(this, 8));
        nav.addView(tab(0, "▤", "الأقسام"), Ui.weightOne());
        nav.addView(tab(1, "◈", "الموديلات"), Ui.weightOne());
        nav.addView(tab(2, "◉", "حسابي"), Ui.weightOne());
        return nav;
    }

    private LinearLayout tab(final int index, String glyph, String label) {
        LinearLayout tab = Ui.column(this);
        tab.setGravity(Gravity.CENTER);
        Ui.pad(tab, this, 4, 10, 4, 10);

        TextView icon = Ui.text(this, glyph, 19, Ui.color(this, R.color.muted), false);
        icon.setGravity(Gravity.CENTER);
        tab.addView(icon);

        TextView text = Ui.text(this, label, 11.5f, Ui.color(this, R.color.muted), false);
        text.setGravity(Gravity.CENTER);
        text.setPadding(0, Ui.dp(this, 3), 0, 0);
        tab.addView(text);
        tabLabels[index] = text;

        tab.setOnClickListener(view -> {
            selectTab(index);
            if (index == 0) loadSections();
            else if (index == 1) {
                mode = MODE_MODELS;
                searchField.setVisibility(EditText.VISIBLE);
                loadModels(searchField.getText().toString().trim());
            } else showAccount();
        });
        return tab;
    }

    private void selectTab(int index) {
        for (int i = 0; i < tabLabels.length; i++) {
            if (tabLabels[i] == null) continue;
            tabLabels[i].setTextColor(Ui.color(this, i == index ? R.color.brand : R.color.muted));
        }
    }

    private void loadSections() {
        mode = MODE_SECTIONS;
        headerSubtitle.setText("الأقسام");
        searchField.setVisibility(EditText.GONE);
        if (Session.demo) {
            adapter.setRows(Demo.sections());
            show("");
            return;
        }
        show("جارٍ التحميل…");
        Api.run(
                () -> Api.getJson(Session.baseUrl, "/v1/catalog/sections", Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<RowAdapter.Row> rows = new ArrayList<>();
                        try {
                            JSONArray sections = new JSONObject(body).optJSONArray("sections");
                            for (int i = 0; sections != null && i < sections.length(); i++) {
                                JSONObject row = sections.getJSONObject(i);
                                rows.add(new RowAdapter.Row(RowAdapter.KIND_SECTION,
                                        row.optString("id"), row.optString("title"), "", null));
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة الأقسام");
                            return;
                        }
                        adapter.setRows(rows);
                        show(rows.isEmpty() ? "لا توجد أقسام" : "");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void loadItems(final String sectionId, final String sectionTitle) {
        mode = MODE_ITEMS;
        headerSubtitle.setText(sectionTitle);
        if (Session.demo) {
            adapter.setRows(Demo.items(sectionId));
            show("");
            return;
        }
        show("جارٍ التحميل…");
        String path = "/v1/library/items?limit=100&sectionId=" + encode(sectionId);
        Api.run(
                () -> Api.getJson(Session.baseUrl, path, Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<RowAdapter.Row> rows = new ArrayList<>();
                        try {
                            JSONArray items = new JSONObject(body).optJSONArray("items");
                            for (int i = 0; items != null && i < items.length(); i++) {
                                JSONObject row = items.getJSONObject(i);
                                long kb = Math.round(row.optDouble("bytes", 0) / 1024);
                                rows.add(new RowAdapter.Row(RowAdapter.KIND_ITEM,
                                        row.optString("id"), row.optString("title"),
                                        kb + " KB", null));
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة الملفات");
                            return;
                        }
                        adapter.setRows(rows);
                        show(rows.isEmpty() ? "لا توجد ملفات في هذا القسم" : "");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void loadModels(String query) {
        headerSubtitle.setText("الموديلات");
        if (Session.demo) {
            List<RowAdapter.Row> filtered = new ArrayList<>();
            String needle = query == null ? "" : query.toLowerCase();
            for (RowAdapter.Row row : Demo.models()) {
                if (!needle.isEmpty() && !row.title.toLowerCase().contains(needle)) continue;
                filtered.add(row);
            }
            adapter.setRows(filtered);
            show(filtered.isEmpty() ? "لا نتائج" : "");
            return;
        }
        show("جارٍ التحميل…");
        String path = "/v1/catalog/models?limit=100&q=" + encode(query);
        Api.run(
                () -> Api.getJson(Session.baseUrl, path, Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<RowAdapter.Row> rows = new ArrayList<>();
                        try {
                            JSONArray models = new JSONObject(body).optJSONArray("models");
                            for (int i = 0; models != null && i < models.length(); i++) {
                                JSONObject row = models.getJSONObject(i);
                                rows.add(new RowAdapter.Row(RowAdapter.KIND_MODEL,
                                        row.optString("id"),
                                        row.optString("brand") + " " + row.optString("model"),
                                        row.optString("brand"), null));
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة الموديلات");
                            return;
                        }
                        adapter.setRows(rows);
                        show(rows.isEmpty() ? "لا نتائج" : "");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void loadCompatibility(final String modelId, final String modelTitle) {
        mode = MODE_COMPAT;
        headerSubtitle.setText(modelTitle);
        if (Session.demo) {
            adapter.setRows(Demo.compat(modelId));
            show("");
            return;
        }
        show("جارٍ التحميل…");
        String path = "/v1/catalog/compatibility?modelId=" + encode(modelId);
        Api.run(
                () -> Api.getJson(Session.baseUrl, path, Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<RowAdapter.Row> rows = new ArrayList<>();
                        try {
                            JSONArray compat = new JSONObject(body).optJSONArray("compatibility");
                            for (int i = 0; compat != null && i < compat.length(); i++) {
                                JSONObject row = compat.getJSONObject(i);
                                rows.add(new RowAdapter.Row(RowAdapter.KIND_COMPAT,
                                        row.optString("part_id"), row.optString("part_name"),
                                        row.optString("note"), row.optString("fit")));
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة التوافقات");
                            return;
                        }
                        adapter.setRows(rows);
                        show(rows.isEmpty() ? "لا توجد توافقات مسجّلة" : "");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void showAccount() {
        mode = MODE_ACCOUNT;
        headerSubtitle.setText("حسابي");
        searchField.setVisibility(EditText.GONE);

        List<RowAdapter.Row> rows = new ArrayList<>();
        rows.add(new RowAdapter.Row(RowAdapter.KIND_SECTION, "me",
                Session.demo ? "زائر تجريبي" : Session.email,
                Session.demo ? "بيانات وهمية — لا اتصال بالخادم" : Session.baseUrl, null));
        rows.add(new RowAdapter.Row(RowAdapter.KIND_COMPAT, "logout",
                "تسجيل الخروج", "إغلاق الجلسة على هذا الجهاز", null));
        adapter.setRows(rows);
        show("");
    }

    private void onRow(int position) {
        if (position < 0 || position >= adapter.getCount()) return;
        RowAdapter.Row row = adapter.getItem(position);

        if (mode == MODE_ACCOUNT) {
            if ("logout".equals(row.id)) {
                Session.clear();
                startActivity(new Intent(this, LoginActivity.class));
                finish();
            }
            return;
        }
        if (mode == MODE_SECTIONS) {
            loadItems(row.id, row.title);
        } else if (mode == MODE_ITEMS) {
            Intent intent = new Intent(this, ViewerActivity.class);
            intent.putExtra("itemId", row.id);
            intent.putExtra("title", row.title);
            startActivity(intent);
        } else if (mode == MODE_MODELS) {
            loadCompatibility(row.id, row.title);
        }
    }

    @Override
    public void onBackPressed() {
        if (mode != MODE_SECTIONS) {
            selectTab(0);
            loadSections();
            return;
        }
        super.onBackPressed();
    }

    private void show(String message) {
        statusView.setText(message);
    }

    private String encode(String value) {
        try {
            return URLEncoder.encode(value == null ? "" : value, "UTF-8");
        } catch (Exception error) {
            return "";
        }
    }
}
