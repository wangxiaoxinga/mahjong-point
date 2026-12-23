package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ScoreEngineTest {
    private static ScoreEngine engine;

    @BeforeAll static void start() throws Exception { engine = new ScoreEngine(TestInputs.MAPPER, TestInputs.properties()); }
    @AfterAll static void stop() { engine.close(); }

    @Test void scoresActualWebCodeAndPaymentGroups() throws Exception {
        ObjectNode input = TestInputs.input();
        JsonNode ron = engine.score(input);
        assertEquals(1, ron.path("han").asInt());
        assertEquals(30, ron.path("fu").asInt());
        assertEquals(1000, ron.path("totalScore").asInt());
        assertTrue(ron.path("shapes").isArray());
        input.put("seatWind", 1);
        assertEquals(1500, engine.score(input).path("totalScore").asInt());
        input.put("seatWind", 2).put("winType", "tsumo").put("honba", 1).put("riichiSticks", 2);
        JsonNode tsumo = engine.score(input);
        assertEquals(20, tsumo.path("fu").asInt());
        assertEquals(800, tsumo.path("payments").get(0).path("withHonba").asInt());
        assertEquals(500, tsumo.path("payments").get(1).path("withHonba").asInt());
        assertEquals(3800, tsumo.path("totalIncome").asInt());
    }

    @Test void preservesPlatformDoubleYakumanAndHighestScore() throws Exception {
        ObjectNode input = TestInputs.input();
        TestInputs.tiles(input, "1m9m1p9p1s9s1z2z3z4z5z6z7z");
        assertEquals(64000, engine.score(input).path("totalScore").asInt());
        ((ObjectNode) input.path("rules")).put("doubleYakuman", false);
        assertEquals(32000, engine.score(input).path("totalScore").asInt());
    }

    @Test void rejectsInvalidHandsWithoutExecutingUserCode() throws Exception {
        ObjectNode input = TestInputs.input();
        input.putArray("hand");
        assertThrows(RuntimeException.class, () -> engine.score(input));
        assertEquals(1000, engine.score(TestInputs.input()).path("totalScore").asInt());
    }
}
