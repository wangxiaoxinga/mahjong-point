package com.mahjongpoint.practice;

import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.StreamReadConstraints;
import com.fasterxml.jackson.core.StreamReadFeature;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

final class DiscardBank {
    static final int MAX_QUESTIONS = 5_000;
    static final int MAX_BYTES = 4 * 1024 * 1024;
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final Pattern GROUP = Pattern.compile("([0-9]+)([mpsz])");
    private static final ObjectMapper JSON = new ObjectMapper(JsonFactory.builder()
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .streamReadConstraints(StreamReadConstraints.builder()
                    .maxNestingDepth(3).maxTokenCount(MAX_QUESTIONS * 30L)
                    .maxStringLength(64).maxNameLength(32).maxNumberLength(8).build())
            .build()).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    // Never expose the source JSON directly. Both input and response have exactly these fields.
    record Question(String id, int fieldWind, int seatWind, String hand, String draw,
            String dora, List<String> rivers, String original, int shanten) {}

    private DiscardBank() {}

    static List<Question> read(Path path) throws IOException {
        require(Files.isRegularFile(path), "需要可读的普通文件");
        require(Files.size(path) <= MAX_BYTES, "文件超过 4 MiB");
        byte[] bytes;
        try (var input = Files.newInputStream(path)) {
            bytes = input.readNBytes(MAX_BYTES + 1);
        }
        require(bytes.length <= MAX_BYTES, "文件超过 4 MiB");
        JsonNode bank = JSON.readTree(bytes);
        require(bank.isArray() && !bank.isEmpty() && bank.size() <= MAX_QUESTIONS, "需要包含 1 到 5000 题的数组");
        var questions = new ArrayList<Question>(bank.size());
        var ids = new HashSet<String>();
        for (JsonNode item : bank) {
            try {
                Question question = parse(item);
                require(ids.add(question.id()), "id 重复");
                questions.add(question);
            } catch (IllegalArgumentException invalid) {
                throw new IllegalArgumentException("第 " + (questions.size() + 1) + " 题格式有误，" + invalid.getMessage());
            }
        }
        return List.copyOf(questions);
    }

    private static Question parse(JsonNode item) {
        require(item.isObject() && item.size() == 9, "仅允许指定的九个字段");
        String id = item.path("id").textValue();
        require(id != null && ID.matcher(id).matches(), "id 无效");
        String hand = item.path("hand").textValue();
        String draw = item.path("draw").textValue();
        String dora = item.path("dora").textValue();
        String original = item.path("original").textValue();
        var counts = new HashMap<String, Integer>();
        addTiles(hand, 13, 13, counts);
        addTiles(draw, 1, 1, counts);
        require(counts.containsKey(original), "original 必须是手牌或摸牌中的一张");
        addTiles(dora, 1, 1, counts);
        JsonNode rows = item.path("rivers");
        require(rows.isArray() && rows.size() == 4, "rivers 需要四家牌河");
        var rivers = new ArrayList<String>(4);
        for (JsonNode row : rows) {
            addTiles(row.textValue(), 0, 24, counts);
            rivers.add(row.textValue());
        }
        return new Question(id, number(item, "fieldWind", 1, 4), number(item, "seatWind", 1, 4),
                hand, draw, dora, List.copyOf(rivers), original, number(item, "shanten", 0, 6));
    }

    private static int number(JsonNode item, String field, int min, int max) {
        JsonNode value = item.path(field);
        require(value.isIntegralNumber() && value.canConvertToInt() && value.intValue() >= min && value.intValue() <= max,
                field + " 超出整数范围");
        return value.intValue();
    }

    private static void addTiles(String text, int min, int max, Map<String, Integer> counts) {
        require(text != null && text.length() <= 2 * max, "牌面格式或长度无效");
        var groups = GROUP.matcher(text);
        int end = 0;
        int size = 0;
        while (groups.find()) {
            require(groups.start() == end, "牌面格式无效");
            end = groups.end();
            String suit = groups.group(2);
            for (char digit : groups.group(1).toCharArray()) {
                require(!suit.equals("z") || digit >= '1' && digit <= '7', "字牌仅允许 1 到 7");
                int limit = digit == '0' ? 1 : digit == '5' && !suit.equals("z") ? 3 : 4;
                require(counts.merge(digit + suit, 1, Integer::sum) <= limit, "手牌和可见牌合计张数超限");
                size++;
            }
        }
        require(end == text.length() && size >= min && size <= max, "牌面格式或张数无效");
    }

    private static void require(boolean valid, String message) {
        if (!valid) throw new IllegalArgumentException(message);
    }
}
