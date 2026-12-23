package com.mahjongpoint.practice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class QuestionServiceTest {
    private final JsonNode result;
    private final QuestionRepository repository = mock(QuestionRepository.class);
    private final ScoreEngine engine = mock(ScoreEngine.class);

    QuestionServiceTest() throws Exception {
        result = TestInputs.MAPPER.readTree("""
                {"han":1,"fu":30,"yakumanCount":0,"totalScore":1000,"totalIncome":1000,"honbaTotal":0,"riichiPoints":0,
                 "payments":[{"label":"放铳者","amount":1000,"withHonba":1000,"count":1}]}
                """);
        var stored = new QuestionRepository.StoredQuestion(1001, 1, 0, TestInputs.input(), TestInputs.MAPPER.readTree("[-1000,1000,0,0]"), 30, 1, 0, 1000, 0, 0, "majsoul", 2024, 1);
        when(repository.randomQuestion(anyString())).thenReturn(stored);
        when(engine.score(any())).thenReturn(result);
    }

    @Test void hidesAnswersAndKeepsFirstSubmissionImmutable() throws Exception {
        var service = new QuestionService(repository, engine, TestInputs.MAPPER, TestInputs.properties());
        JsonNode question = service.question("all");
        assertFalse(question.has("result"));
        assertFalse(question.has("winId"));
        assertFalse(question.path("input").has("computed_fu"));
        ObjectNode payload = (ObjectNode) TestInputs.MAPPER.readTree("{\"answer\":{\"kind\":\"normal\",\"han\":1,\"fu\":30,\"payments\":[1000]}}");
        payload.put("id", question.path("id").asText());
        JsonNode graded = service.submit(payload);
        assertTrue(graded.path("correct").asBoolean());
        ((ObjectNode) payload.path("answer")).put("fu", 20);
        assertEquals(graded, service.submit(payload));
    }

    @Test void supportsRevealAndRejectsUnknownAndExpiredQuestions() throws Exception {
        var properties = new PracticeProperties(Duration.ofMillis(100), 10, 60, 100, 1, true, List.of());
        var service = new QuestionService(repository, engine, TestInputs.MAPPER, properties);
        JsonNode question = service.question("all");
        ObjectNode payload = TestInputs.MAPPER.createObjectNode().put("id", question.path("id").asText()).put("reveal", true);
        assertTrue(service.submit(payload).path("correct").isNull());
        Thread.sleep(150);
        assertEquals(410, assertThrows(ApiException.class, () -> service.submit(payload)).status());
        payload.put("id", "missing");
        assertEquals(410, assertThrows(ApiException.class, () -> service.submit(payload)).status());
    }

    @Test void validatesIntegerAnswersAndDistinguishesKazoeFromNamedYakuman() throws Exception {
        ObjectNode answer = (ObjectNode) TestInputs.MAPPER.readTree("{\"kind\":\"normal\",\"han\":1,\"fu\":30,\"payments\":[1000]}");
        assertTrue(QuestionService.grade(answer, result, TestInputs.MAPPER).path("correct").asBoolean());
        answer.put("fu", 30.5);
        assertThrows(ApiException.class, () -> QuestionService.grade(answer, result, TestInputs.MAPPER));
        answer.put("fu", 30).put("han", 13);
        ObjectNode kazoe = result.deepCopy();
        kazoe.put("han", 13);
        assertTrue(QuestionService.grade(answer, kazoe, TestInputs.MAPPER).path("correct").asBoolean());
        answer.put("kind", "yakuman").put("yakumanCount", 2);
        ObjectNode named = result.deepCopy();
        named.put("yakumanCount", 2);
        assertTrue(QuestionService.grade(answer, named, TestInputs.MAPPER).path("correct").asBoolean());
        answer.put("yakumanCount", 1);
        assertFalse(QuestionService.grade(answer, named, TestInputs.MAPPER).path("correct").asBoolean());
    }

    @Test void enforcesCapacityWithoutDiscardingAnExistingQuestion() {
        var properties = new PracticeProperties(Duration.ofMinutes(20), 1, 60, 100, 1, true, List.of());
        var service = new QuestionService(repository, engine, TestInputs.MAPPER, properties);
        JsonNode question = service.question("all");
        assertEquals(429, assertThrows(ApiException.class, () -> service.question("all")).status());
        ObjectNode payload = TestInputs.MAPPER.createObjectNode().put("id", question.path("id").asText()).put("reveal", true);
        assertEquals(result, service.submit(payload).path("result"));
    }

    @Test void selectsUniformOrdinalsAndRejectsSourcePaymentMismatch() throws Exception {
        var buckets = List.of(new QuestionRepository.Bucket(1, 1, 2), new QuestionRepository.Bucket(2, 2, 3));
        assertEquals(1, QuestionRepository.select(buckets, 1).bucket().number());
        assertEquals(2, QuestionRepository.select(buckets, 2).bucket().number());
        assertEquals(2, QuestionRepository.select(buckets, 4).offset());
        assertThrows(IllegalArgumentException.class, () -> QuestionRepository.select(buckets, 5));
        var wrong = new QuestionRepository.StoredQuestion(1002, 1, 0, TestInputs.input(), TestInputs.MAPPER.readTree("[0,1000,-1000,0]"), 30, 1, 0, 1000, 0, 0, "majsoul", 2024, 1);
        assertThrows(IllegalStateException.class, () -> QuestionValidation.verify(wrong, result));
    }
}
