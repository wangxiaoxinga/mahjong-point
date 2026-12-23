package com.mahjongpoint.practice;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = PracticeController.class, properties = "practice.enabled=true")
class PracticeControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean QuestionService service;

    @Test void healthAndQuestionKeepFrontendProtocolAndPreventCaching() throws Exception {
        when(service.ready()).thenReturn(true);
        when(service.question("tenhou")).thenReturn(TestInputs.MAPPER.readTree("{\"id\":\"opaque-token\",\"input\":{},\"source\":{\"platform\":\"tenhou\"},\"expiresInSeconds\":1200}"));
        mvc.perform(get("/api/practice/health")).andExpect(status().isOk()).andExpect(jsonPath("$.ready").value(true));
        mvc.perform(get("/api/practice/question?platform=tenhou")).andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.source.platform").value("tenhou")).andExpect(jsonPath("$.result").doesNotExist());
    }

    @Test void rejectsCrossOriginOversizeMalformedAndWrongMediaType() throws Exception {
        mvc.perform(get("/api/practice/question").header("Origin", "https://evil.example")).andExpect(status().isForbidden());
        mvc.perform(post("/api/practice/answer").contentType("application/json").content("x".repeat(8193))).andExpect(status().isPayloadTooLarge());
        mvc.perform(post("/api/practice/answer").contentType("application/json").content("{")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/practice/answer").contentType("text/plain").content("{}")).andExpect(status().isUnsupportedMediaType());
    }
}
