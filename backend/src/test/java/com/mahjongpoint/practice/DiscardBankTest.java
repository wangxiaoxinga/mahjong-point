package com.mahjongpoint.practice;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class DiscardBankTest {
    private static final String QUESTION = """
            {"id":"demo-1","fieldWind":1,"seatWind":4,"hand":"123456m123p456s1z","draw":"2z","dora":"9p",
             "rivers":["","0p","2s",""],"original":"2z","shanten":0}
            """;
    private static final String BANK = "[" + QUESTION + "]";
    @TempDir Path directory;

    private Path bank(String json) throws Exception {
        return Files.writeString(directory.resolve("private-bank.json"), json);
    }

    @Test void returnsOnlyValidatedQuestionsAndDoesNotRereadFilesFromRequests() throws Exception {
        Path path = bank(BANK);
        var controller = new DiscardController(path.toString());
        var mvc = MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new ApiErrors())
                .addFilters(new ApiGuard(TestInputs.properties(), TestInputs.MAPPER)).build();
        bank("[]");
        var response = mvc.perform(get("/api/discard/questions?path=other.json"))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andReturn().getResponse();
        assertEquals(TestInputs.MAPPER.readTree(BANK), TestInputs.MAPPER.readTree(response.getContentAsByteArray()));
    }

    @Test void rejectsExtraMissingOrDuplicateFieldsAndWrongJsonTypes() throws Exception {
        for (String invalid : List.of("[]", "{}", BANK + " []", "[" + QUESTION + "," + QUESTION + "]",
                BANK.replace("\"id\"", "\"year\":2000,\"id\""),
                BANK.replace("\"id\"", "\"id\":\"other\",\"id\""),
                BANK.replace("\"id\"", "\"scores\""), BANK.replace("\"demo-1\"", "123"),
                BANK.replace("demo-1", "../private"), BANK.replace("\"shanten\":0", "\"shanten\":\"0\""),
                BANK.replace("\"fieldWind\":1", "\"fieldWind\":0"), BANK.replace("\"seatWind\":4", "\"seatWind\":5"),
                BANK.replace("\"shanten\":0", "\"shanten\":7"), BANK.replace("\"0p\",", ""),
                BANK.replace("\"0p\"", "null"), BANK.replace("\"0p\"", "\"0z\""))) {
            var controller = new DiscardController(bank(invalid).toString());
            assertEquals(503, assertThrows(ApiException.class, controller::questions).status());
        }
    }

    @Test void rejectsMalformedTilesMissingDiscardAndImpossibleCopies() throws Exception {
        for (String invalid : List.of(BANK.replace("123456m", "12345m"), BANK.replace("123456m", "123456m?"),
                BANK.replace("9p", "99p"), BANK.replace("\"original\":\"2z\"", "\"original\":\"9p\""),
                BANK.replace("2s", "0p"), BANK.replace("2s", "555m"), BANK.replace("2s", "1111z"),
                BANK.replace("2s", "123456789m123456789p1234567s"))) {
            assertThrows(IllegalArgumentException.class, () -> DiscardBank.read(bank(invalid)));
        }
    }

    @Test void limitsFileSizeAndNumberOfQuestions() throws Exception {
        String questions = IntStream.range(0, DiscardBank.MAX_QUESTIONS)
                .mapToObj(i -> QUESTION.replace("demo-1", "q" + i)).collect(Collectors.joining(","));
        assertEquals(DiscardBank.MAX_QUESTIONS, DiscardBank.read(bank("[" + questions + "]")).size());
        assertThrows(IllegalArgumentException.class, () -> DiscardBank.read(bank("[" + questions + "," + QUESTION + "]")));
        assertThrows(IllegalArgumentException.class, () -> DiscardBank.read(bank(BANK + " ".repeat(DiscardBank.MAX_BYTES))));
    }

    @Test void unconfiguredAndInvalidFilesReturnOnlyGenericErrors() throws Exception {
        for (String path : List.of("", directory.toString(), directory.resolve("missing.json").toString(),
                bank("[{\"private\":\"sensitive\"}]").toString())) {
            var mvc = MockMvcBuilders.standaloneSetup(new DiscardController(path)).setControllerAdvice(new ApiErrors()).build();
            mvc.perform(get("/api/discard/questions")).andExpect(status().isServiceUnavailable())
                    .andExpect(content().json("{\"error\":\"何切题库未启用或配置无效\"}", JsonCompareMode.STRICT));
        }
    }
}
