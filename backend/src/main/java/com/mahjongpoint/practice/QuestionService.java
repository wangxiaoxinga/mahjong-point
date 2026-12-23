package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import java.util.List;
import java.util.UUID;

public class QuestionService {
    private final QuestionRepository repository;
    private final ScoreEngine engine;
    private final ObjectMapper mapper;
    private final PracticeProperties properties;
    private final Cache<String, Session> sessions;

    private static class Session {
        final JsonNode result;
        JsonNode response;
        Session(JsonNode result) { this.result = result; }
    }

    public QuestionService(QuestionRepository repository, ScoreEngine engine, ObjectMapper mapper, PracticeProperties properties) {
        this.repository = repository;
        this.engine = engine;
        this.mapper = mapper;
        this.properties = properties;
        sessions = Caffeine.newBuilder().expireAfterWrite(properties.questionTtl()).maximumSize(properties.maxQuestions()).build();
    }

    public boolean ready() { return repository.ready(); }

    public JsonNode question(String platform) {
        var stored = repository.randomQuestion(platform);
        JsonNode result = engine.score(stored.input());
        QuestionValidation.verify(stored, result);
        String id = UUID.randomUUID().toString();
        synchronized (sessions) {
            sessions.cleanUp();
            if (sessions.estimatedSize() >= properties.maxQuestions()) throw new ApiException(429, "练习请求过多，请稍后重试");
            sessions.put(id, new Session(result));
        }
        ObjectNode response = mapper.createObjectNode().put("id", id).put("expiresInSeconds", properties.questionTtl().toSeconds());
        ObjectNode input = response.putObject("input");
        for (String field : List.of("hand", "winningTile", "melds", "fieldWind", "seatWind", "winType", "doraIndicators", "uraDoraIndicators", "honba", "riichiSticks", "conditions", "rules")) {
            input.set(field, stored.input().path(field));
        }
        response.putObject("source").put("platform", stored.platform()).put("year", stored.year()).put("kyoku", stored.kyoku());
        return response;
    }

    public JsonNode submit(JsonNode payload) {
        if (payload == null || !payload.isObject() || !payload.path("id").isTextual() || payload.path("id").asText().length() > 64
                || payload.has("reveal") && !payload.path("reveal").isBoolean()) throw new ApiException(400, "请求格式无效");
        Session session = sessions.getIfPresent(payload.path("id").asText());
        if (session == null) throw new ApiException(410, "题目已过期或服务已重启，请抽取下一题");
        synchronized (session) {
            if (session.response != null) return session.response;
            boolean reveal = payload.path("reveal").asBoolean(false);
            ObjectNode response = reveal ? mapper.createObjectNode().putNull("correct") : grade(payload.path("answer"), session.result, mapper);
            if (reveal) response.putArray("checks");
            response.put("revealed", reveal).put("answerSource", "engine_computed_payment_verified");
            response.set("result", session.result);
            session.response = response;
            return response;
        }
    }

    static ObjectNode grade(JsonNode answer, JsonNode result, ObjectMapper mapper) {
        String kind = answer.path("kind").asText();
        JsonNode payments = answer.path("payments");
        if (!answer.isObject() || !List.of("normal", "yakuman").contains(kind) || !payments.isArray() || payments.size() != result.path("payments").size()) throw new ApiException(400, "答案格式无效");
        for (JsonNode payment : payments) if (!integer(payment, 1000000)) throw new ApiException(400, "付款必须为非负整数");
        if (kind.equals("normal") && (!integer(answer.path("han"), 100) || !integer(answer.path("fu"), 500))) throw new ApiException(400, "请填写有效的番数和符数");
        if (kind.equals("yakuman") && (!integer(answer.path("yakumanCount"), 20) || answer.path("yakumanCount").asInt() < 1)) throw new ApiException(400, "请填写有效的役满倍数");
        ObjectNode response = mapper.createObjectNode();
        ArrayNode checks = response.putArray("checks");
        boolean isYakuman = result.path("yakumanCount").asInt() > 0;
        check(checks, "普通和牌 / 役满判断", kind.equals("yakuman") == isYakuman);
        if (isYakuman) check(checks, "役满倍数", kind.equals("yakuman") && answer.path("yakumanCount").asInt() == result.path("yakumanCount").asInt());
        else {
            check(checks, "番数", kind.equals("normal") && answer.path("han").asInt() == result.path("han").asInt());
            check(checks, "符数", kind.equals("normal") && answer.path("fu").asInt() == result.path("fu").asInt());
        }
        for (int index = 0; index < payments.size(); index++) {
            JsonNode expected = result.path("payments").get(index);
            check(checks, expected.path("label").asText() + "付款", payments.get(index).asInt() == expected.path("withHonba").asInt());
        }
        boolean correct = true;
        for (JsonNode item : checks) if (!item.path("correct").asBoolean()) correct = false;
        return response.put("correct", correct);
    }

    private static boolean integer(JsonNode value, int maximum) {
        return value.isIntegralNumber() && value.canConvertToInt() && value.intValue() >= 0 && value.intValue() <= maximum;
    }

    private static void check(ArrayNode checks, String label, boolean correct) { checks.addObject().put("label", label).put("correct", correct); }
}
