package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.util.List;

final class TestInputs {
    static final ObjectMapper MAPPER = new ObjectMapper();

    static PracticeProperties properties() {
        return new PracticeProperties(Duration.ofMinutes(20), 100, 60, 100, 1, true, List.of("https://mahjong.example.com"));
    }

    static ObjectNode input() throws Exception {
        ObjectNode input = (ObjectNode) MAPPER.readTree("""
                {"hand":[],"winningTile":{"suit":"m","value":1},"melds":[],"fieldWind":1,"seatWind":2,"winType":"ron",
                "doraIndicators":[],"uraDoraIndicators":[],"honba":0,"riichiSticks":0,
                "conditions":{"riichi":0,"ippatsu":false,"lastTile":false,"chankan":false,"rinshan":false,"heavenly":0},
                "rules":{"openTanyao":true,"redDora":true,"kiriage":false,"countedYakuman":true,"doubleYakuman":true,"stackYakuman":true,"doubleWindPairFu":4}}
                """);
        tiles(input, "2m3m4m5m6m2p3p4p8p8p1s2s3s");
        return input;
    }

    static void tiles(ObjectNode input, String notation) {
        var hand = input.putArray("hand");
        for (int index = 0; index < notation.length(); index += 2) {
            hand.addObject().put("suit", notation.substring(index + 1, index + 2)).put("value", Integer.parseInt(notation.substring(index, index + 1)));
        }
    }
}
