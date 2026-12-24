package com.fixphone.phonex.client;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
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

    private final List<String> labels = new ArrayList<>();
    private final List<String> ids = new ArrayList<>();
    private ListView listView;
    private TextView statusView;
    private EditText searchField;
    private ArrayAdapter<String> adapter;
    private int mode = MODE_SECTIONS;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Session.token.isEmpty()) {
            startActivity(new Intent(this, LoginActivity.class));
            finish();
            return;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(12);
        root.setPadding(pad, pad, pad, 0);

        LinearLayout tabs = new LinearLayout(this);
        Button sections = new Button(this);
        sections.setText(R.string.sections);
        sections.setOnClickListener(view -> loadSections());
        Button models = new Button(this);
        models.setText(R.string.models);
        models.setOnClickListener(view -> {
            mode = MODE_MODELS;
            searchField.setVisibility(EditText.VISIBLE);
            loadModels("");
        });
        tabs.addView(sections);
        tabs.addView(models);
        root.addView(tabs, matchWidth());

        searchField = new EditText(this);
        searchField.setHint(R.string.search_hint);
        searchField.setSingleLine(true);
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
        root.addView(searchField, matchWidth());

        statusView = new TextView(this);
        root.addView(statusView, matchWidth());

        listView = new ListView(this);
        adapter = new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, labels);
        listView.setAdapter(adapter);
        listView.setOnItemClickListener((parent, view, position, id) -> onRow(position));
        root.addView(listView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        setContentView(root);
        if (Session.demo) show("نسخة تجريبية — بيانات وهمية");
        loadSections();
    }

    private void loadSections() {
        mode = MODE_SECTIONS;
        searchField.setVisibility(EditText.GONE);
        if (Session.demo) {
            List<String> names = new ArrayList<>();
            List<String> values = new ArrayList<>();
            for (Demo.Row row : Demo.sections()) {
                values.add(row.id);
                names.add(row.title);
            }
            render(names, values, "لا توجد أقسام");
            return;
        }
        show("جارٍ التحميل…");
        Api.run(
                () -> Api.getJson(Session.baseUrl, "/v1/catalog/sections", Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<String> names = new ArrayList<>();
                        List<String> values = new ArrayList<>();
                        try {
                            JSONArray sections = new JSONObject(body).optJSONArray("sections");
                            for (int i = 0; sections != null && i < sections.length(); i++) {
                                JSONObject row = sections.getJSONObject(i);
                                values.add(row.optString("id"));
                                names.add(row.optString("title"));
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة الأقسام");
                            return;
                        }
                        render(names, values, "لا توجد أقسام");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void loadItems(String sectionId) {
        mode = MODE_ITEMS;
        if (Session.demo) {
            List<String> names = new ArrayList<>();
            List<String> values = new ArrayList<>();
            for (Demo.Row row : Demo.items(sectionId)) {
                values.add(row.id);
                names.add(row.title);
            }
            render(names, values, "لا توجد ملفات في هذا القسم");
            return;
        }
        show("جارٍ التحميل…");
        String path = "/v1/library/items?limit=100&sectionId=" + encode(sectionId);
        Api.run(
                () -> Api.getJson(Session.baseUrl, path, Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<String> names = new ArrayList<>();
                        List<String> values = new ArrayList<>();
                        try {
                            JSONArray items = new JSONObject(body).optJSONArray("items");
                            for (int i = 0; items != null && i < items.length(); i++) {
                                JSONObject row = items.getJSONObject(i);
                                values.add(row.optString("id"));
                                long kb = Math.round(row.optDouble("bytes", 0) / 1024);
                                names.add(row.optString("title") + " — " + kb + " KB");
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة الملفات");
                            return;
                        }
                        render(names, values, "لا توجد ملفات في هذا القسم");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void loadModels(String query) {
        if (Session.demo) {
            List<String> names = new ArrayList<>();
            List<String> values = new ArrayList<>();
            String needle = query == null ? "" : query.toLowerCase();
            for (Demo.Row row : Demo.models()) {
                if (!needle.isEmpty() && !row.title.toLowerCase().contains(needle)) continue;
                values.add(row.id);
                names.add(row.title);
            }
            render(names, values, "لا نتائج");
            return;
        }
        show("جارٍ التحميل…");
        String path = "/v1/catalog/models?limit=100&q=" + encode(query);
        Api.run(
                () -> Api.getJson(Session.baseUrl, path, Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<String> names = new ArrayList<>();
                        List<String> values = new ArrayList<>();
                        try {
                            JSONArray models = new JSONObject(body).optJSONArray("models");
                            for (int i = 0; models != null && i < models.length(); i++) {
                                JSONObject row = models.getJSONObject(i);
                                values.add(row.optString("id"));
                                names.add(row.optString("brand") + " " + row.optString("model"));
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة الموديلات");
                            return;
                        }
                        render(names, values, "لا نتائج");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void loadCompatibility(String modelId) {
        mode = MODE_COMPAT;
        if (Session.demo) {
            List<String> names = new ArrayList<>();
            List<String> values = new ArrayList<>();
            for (Demo.Row row : Demo.compat(modelId)) {
                values.add(row.id);
                names.add(row.title);
            }
            render(names, values, "لا توجد توافقات مسجّلة");
            return;
        }
        show("جارٍ التحميل…");
        String path = "/v1/catalog/compatibility?modelId=" + encode(modelId);
        Api.run(
                () -> Api.getJson(Session.baseUrl, path, Session.token),
                new Api.Result<String>() {
                    @Override
                    public void onSuccess(String body) {
                        List<String> names = new ArrayList<>();
                        List<String> values = new ArrayList<>();
                        try {
                            JSONArray rows = new JSONObject(body).optJSONArray("compatibility");
                            for (int i = 0; rows != null && i < rows.length(); i++) {
                                JSONObject row = rows.getJSONObject(i);
                                values.add(row.optString("part_id"));
                                names.add(row.optString("part_name") + " — " + row.optString("fit"));
                            }
                        } catch (Exception error) {
                            show("تعذّر قراءة التوافقات");
                            return;
                        }
                        render(names, values, "لا توجد توافقات مسجّلة");
                    }

                    @Override
                    public void onFailure(String message) {
                        show(message);
                    }
                });
    }

    private void onRow(int position) {
        if (position < 0 || position >= ids.size()) return;
        String id = ids.get(position);
        if (mode == MODE_SECTIONS) {
            loadItems(id);
        } else if (mode == MODE_ITEMS) {
            Intent intent = new Intent(this, ViewerActivity.class);
            intent.putExtra("itemId", id);
            intent.putExtra("title", labels.get(position));
            startActivity(intent);
        } else if (mode == MODE_MODELS) {
            loadCompatibility(id);
        }
    }

    @Override
    public void onBackPressed() {
        if (mode != MODE_SECTIONS) {
            loadSections();
            return;
        }
        super.onBackPressed();
    }

    private void render(List<String> names, List<String> values, String emptyMessage) {
        labels.clear();
        ids.clear();
        labels.addAll(names);
        ids.addAll(values);
        if (adapter != null) adapter.notifyDataSetChanged();
        show(labels.isEmpty() ? emptyMessage : "");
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

    private LinearLayout.LayoutParams matchWidth() {
        return new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density);
    }
}
