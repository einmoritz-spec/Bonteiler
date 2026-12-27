package de.bonteiler.app;

import android.app.Activity;
import android.graphics.Insets;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.LayoutInflater;
import android.view.View;
import android.view.WindowInsets;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Das + im Widget: schreiben, bestätigen, gleich das Nächste. Ein Tipp daneben schließt. */
public class AddActivity extends Activity {
    private EditText input;
    private LinearLayout hints;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.add);
        getWindow().setDecorFitsSystemWindows(false);
        View outside = findViewById(R.id.outside);
        outside.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        outside.setOnClickListener(v -> finish());
        hints = findViewById(R.id.hints);
        input = findViewById(R.id.input);
        input.requestFocus();
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int n, int c) {}
            @Override public void onTextChanged(CharSequence s, int a, int n, int c) {}
            @Override public void afterTextChanged(Editable s) { drawHints(s.toString()); }
        });
        input.setOnEditorActionListener((v, action, e) -> { submit(input.getText().toString()); return true; });
        findViewById(R.id.ok).setOnClickListener(v -> submit(input.getText().toString()));
    }

    /** Leer bestätigt heißt fertig. */
    private void submit(String text) {
        String name = Store.add(this, text);
        if (name == null) { finish(); return; }
        ListWidget.refresh(this);
        input.setText("");
        input.setHint(getString(R.string.added, name));
    }

    private void drawHints(String text) {
        hints.removeAllViews();
        int qty = Store.qty(this, text);
        for (ShoppingList.Known k : Store.suggest(this, text)) {
            View row = LayoutInflater.from(this).inflate(R.layout.hint, hints, false);
            ((TextView) row.findViewById(R.id.name)).setText(k.name);
            ((TextView) row.findViewById(R.id.price)).setText(k.price);
            row.setOnClickListener(v -> submit(qty > 1 ? qty + " " + k.name : k.name));
            hints.addView(row);
        }
    }
}
