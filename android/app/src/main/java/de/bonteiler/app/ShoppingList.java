package de.bonteiler.app;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Abbild der Einkaufsliste für das Widget, ohne Android-Klassen (getestet in src/test).
 *
 * Die Wahrheit liegt in der Web-App. Sie veröffentlicht die offenen Artikel und alle bekannten Namen.
 * Was im Widget passiert, steht zusätzlich als nummerierter Auftrag bereit, bis die Web-App ihn
 * übernommen hat. So geht nichts verloren, auch wenn sie gerade nicht läuft.
 */
final class ShoppingList {
    /** So lange bleibt Abgehaktes durchgestrichen stehen, um es zurückholen zu können. */
    static final long GRACE_MS = 4000;
    private static final Pattern QTY = Pattern.compile("^(\\d{1,2})\\s*[x×]?\\s+(\\S.*)$", Pattern.CASE_INSENSITIVE);

    static final class Item {
        final String name; final int qty; final boolean done;
        Item(String name, int qty, boolean done) { this.name = name; this.qty = qty; this.done = done; }
    }
    static final class Known {
        final String name, price;
        Known(String name, String price) { this.name = name; this.price = price; }
    }

    private final JSONObject root;

    ShoppingList(String json) {
        JSONObject o;
        try { o = new JSONObject(json); } catch (JSONException e) { o = new JSONObject(); }
        root = o;
    }

    @Override public String toString() { return root.toString(); }

    private JSONArray array(String key) {
        JSONArray a = root.optJSONArray(key);
        if (a == null) put(root, key, a = new JSONArray());
        return a;
    }

    private static void put(JSONObject o, String key, Object value) {
        try { o.put(key, value); } catch (JSONException e) { throw new IllegalArgumentException(e); }
    }

    static String id(String name) { return name.trim().toLowerCase(Locale.ROOT); }

    private JSONObject find(String name) {
        JSONArray items = array("items");
        for (int i = 0; i < items.length(); i++) {
            JSONObject x = items.optJSONObject(i);
            if (x != null && id(x.optString("name")).equals(id(name))) return x;
        }
        return null;
    }

    /** Neuer Stand aus der Web-App. Aufträge bis {@code ack} stecken schon darin, spätere kommen wieder obendrauf. */
    void publish(String json, long ack) throws JSONException {
        JSONObject in = new JSONObject(json);
        put(root, "items", in.getJSONArray("items"));
        put(root, "known", in.getJSONArray("known"));
        put(root, "next", Math.max(root.optLong("next", 1), ack + 1));
        JSONArray open = new JSONArray(), ops = array("ops");
        for (int i = 0; i < ops.length(); i++) {
            JSONObject op = ops.getJSONObject(i);
            if (op.optLong("id") <= ack) continue;
            open.put(op);
            apply(op, 0);
        }
        put(root, "ops", open);
    }

    String pending() { return array("ops").toString(); }

    private void queue(JSONObject op, long now) {
        long id = root.optLong("next", 1);
        put(op, "id", id);
        put(root, "next", id + 1);
        array("ops").put(op);
        apply(op, now);
    }

    void tick(String name, boolean done, String at, long now) {
        JSONObject op = new JSONObject();
        put(op, "type", "tick"); put(op, "name", name); put(op, "done", done); put(op, "at", at);
        queue(op, now);
    }

    /** Nimmt auch „2 Milch“. Gibt den eingetragenen Namen zurück oder null, wenn nichts da war. */
    String add(String text, String at, long now) {
        Item e = parse(text);
        if (e.name.isEmpty()) return null;
        JSONObject op = new JSONObject();
        put(op, "type", "add"); put(op, "name", e.name); put(op, "qty", e.qty); put(op, "at", at);
        queue(op, now);
        return e.name;
    }

    private void apply(JSONObject op, long now) {
        JSONObject x = find(op.optString("name"));
        if (op.optString("type").equals("tick")) {
            if (x == null) return;
            put(x, "done", op.optBoolean("done"));
            put(x, "doneAt", now);
            return;
        }
        int qty = op.optInt("qty", 1);
        if (x == null) {
            x = new JSONObject();
            put(x, "name", op.optString("name")); put(x, "qty", qty);
            array("items").put(x);
        } else put(x, "qty", x.optBoolean("done") ? qty : x.optInt("qty", 1) + qty);
        put(x, "done", false);
    }

    /** Offene Artikel und was gerade eben abgehakt wurde. */
    List<Item> visible(long now) {
        List<Item> out = new ArrayList<>();
        JSONArray items = array("items");
        for (int i = 0; i < items.length(); i++) {
            JSONObject x = items.optJSONObject(i);
            if (x == null) continue;
            boolean done = x.optBoolean("done");
            if (done && Math.abs(now - x.optLong("doneAt")) >= GRACE_MS) continue;
            out.add(new Item(x.optString("name"), x.optInt("qty", 1), done));
        }
        return out;
    }

    private Known known(String name) {
        JSONArray known = array("known");
        for (int i = 0; i < known.length(); i++) {
            JSONObject k = known.optJSONObject(i);
            if (k != null && id(k.optString("name")).equals(id(name))) return new Known(k.optString("name"), k.optString("price"));
        }
        return null;
    }

    /** Wie parseEntry in data.js: „7 Up“ bleibt heil, wenn es bekannt ist. */
    Item parse(String text) {
        String name = text.trim().replaceAll("\\s+", " ");
        Known k = known(name);
        if (k != null) return new Item(k.name, 1, false);
        Matcher m = QTY.matcher(name);
        if (!m.matches() || Integer.parseInt(m.group(1)) == 0) return new Item(name, 1, false);
        k = known(m.group(2));
        return new Item(k != null ? k.name : m.group(2), Integer.parseInt(m.group(1)), false);
    }

    private static String norm(String s) {
        return s.toLowerCase(Locale.ROOT).replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss");
    }

    /** Namensanfang vor Wortanfang vor Wortmitte. Die Web-App liefert schon nach Häufigkeit sortiert. */
    List<Known> suggest(String text, int limit) {
        List<Known> out = new ArrayList<>();
        String q = norm(parse(text).name);
        if (q.isEmpty()) return out;
        JSONArray known = array("known");
        for (int rank = 0; rank < 3; rank++) {
            for (int i = 0; i < known.length() && out.size() < limit; i++) {
                JSONObject k = known.optJSONObject(i);
                if (k != null && rank(norm(k.optString("name")), q) == rank) out.add(new Known(k.optString("name"), k.optString("price")));
            }
        }
        return out;
    }

    private static int rank(String name, String q) {
        if (name.startsWith(q)) return 0;
        for (String w : name.split("[\\s.\\-/]+")) if (w.startsWith(q)) return 1;
        return name.contains(q) ? 2 : 3;
    }
}
