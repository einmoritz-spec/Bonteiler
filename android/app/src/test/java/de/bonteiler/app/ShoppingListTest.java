package de.bonteiler.app;

import static org.junit.Assert.*;

import org.json.JSONArray;
import org.junit.Before;
import org.junit.Test;

import java.util.List;
import java.util.stream.Collectors;

public class ShoppingListTest {
    private static final String AT = "2026-12-27T20:00";
    private static final String WEB = "{\"items\":[{\"name\":\"Brot\",\"qty\":1},{\"name\":\"Milch\",\"qty\":2}],"
        + "\"known\":[{\"name\":\"Milka Alpenmilch\",\"price\":\"1,51 €\"},{\"name\":\"H-Milch 3,5%\",\"price\":\"1,12 €\"},{\"name\":\"7 Up\",\"price\":\"\"},{\"name\":\"Käse\",\"price\":\"\"}]}";
    private ShoppingList l;

    @Before public void setUp() throws Exception { l = new ShoppingList("{}"); l.publish(WEB, 0); }

    private String show(long now) {
        return l.visible(now).stream().map(x -> (x.done ? "-" : "") + x.qty + " " + x.name).collect(Collectors.joining(", "));
    }

    @Test public void leerUndKaputt() {
        assertTrue(new ShoppingList("{}").visible(0).isEmpty());
        assertTrue(new ShoppingList("kaputt").visible(0).isEmpty());
        assertNull(l.add("   ", AT, 0));
        assertEquals("[]", l.pending());
    }

    @Test public void abhakenBleibtKurzStehen() {
        l.tick("Brot", true, AT, 1000);
        assertEquals("-1 Brot, 2 Milch", show(2000));
        assertEquals("2 Milch", show(1000 + ShoppingList.GRACE_MS));
        l.tick("Brot", false, AT, 3000);
        assertEquals("1 Brot, 2 Milch", show(99999));
    }

    @Test public void aufschreiben() {
        assertEquals("Eier", l.add("3x Eier", AT, 0));
        l.add("milch", AT, 0);
        assertEquals("1 Brot, 3 Milch, 3 Eier", show(0));
    }

    @Test public void abgehaktesNeuAufschreibenBeginntVonVorn() {
        l.tick("Milch", true, AT, 0);
        l.add("Milch", AT, 0);
        assertEquals("1 Brot, 1 Milch", show(99999));
    }

    @Test public void auftraegeWartenBisZurBestaetigung() throws Exception {
        l.tick("Brot", true, AT, 0);
        l.add("Eier", AT, 0);
        JSONArray ops = new JSONArray(l.pending());
        assertEquals(2, ops.length());
        assertEquals(1, ops.getJSONObject(0).getLong("id"));
        // Web-App kennt erst den ersten Auftrag: der zweite kommt wieder obendrauf
        l.publish("{\"items\":[{\"name\":\"Milch\",\"qty\":2}],\"known\":[]}", 1);
        assertEquals("2 Milch, 1 Eier", show(99999));
        assertEquals(1, new JSONArray(l.pending()).length());
        l.publish("{\"items\":[{\"name\":\"Milch\",\"qty\":2},{\"name\":\"Eier\",\"qty\":1}],\"known\":[]}", 2);
        assertEquals("[]", l.pending());
        assertEquals("2 Milch, 1 Eier", show(99999));
    }

    @Test public void nummernLaufenNieRueckwaerts() throws Exception {
        l.publish(WEB, 40);
        l.add("Eier", AT, 0);
        assertEquals(41, new JSONArray(l.pending()).getJSONObject(0).getLong("id"));
    }

    @Test public void ueberlebtSpeichern() {
        l.tick("Brot", true, AT, 0);
        l = new ShoppingList(l.toString());
        assertEquals("2 Milch", show(99999));
        assertTrue(l.pending().contains("Brot"));
    }

    @Test public void vorschlaege() {
        assertEquals(List.of("Milka Alpenmilch", "H-Milch 3,5%"), names("2 mil"));
        assertEquals(List.of("Käse"), names("kae"));
        assertEquals(List.of("7 Up"), names("7 up"));
        assertEquals(1, l.parse("7 up").qty);
        assertTrue(names("").isEmpty());
    }

    private List<String> names(String q) { return l.suggest(q, 3).stream().map(k -> k.name).collect(Collectors.toList()); }
}
