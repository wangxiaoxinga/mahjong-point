package com.mahjongpoint.practice;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(PhotoController.class)
@Import(PhotoRecognition.class)
class PhotoControllerTest {
    static final String URL = "/api/photo/recognize";
    @Autowired MockMvc mvc;
    @Autowired PhotoRecognition recognition;
    @MockitoBean PhotoClassifier classifier;
    @MockitoBean PhotoDetector detector;

    private void enable() throws Exception {
        when(detector.available()).thenReturn(true);
        when(detector.detect(any())).thenReturn(List.of());
        when(classifier.available()).thenReturn(true);
    }

    private static byte[] photo(int width, int height, int count) throws IOException {
        var image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        var graphics = image.createGraphics();
        graphics.setColor(Color.WHITE);
        for (int i = 0; i < count; i++) graphics.fillRect(30 + i % 11 * 55, 50 + i / 11 * 100, 48, 66);
        graphics.dispose();
        var output = new ByteArrayOutputStream();
        ImageIO.write(image, "jpeg", output);
        return output.toByteArray();
    }

    @Test void requiresBothModels() throws Exception {
        when(classifier.available()).thenReturn(true);
        mvc.perform(get("/api/photo/status")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store")).andExpect(jsonPath("$.available").value(false));
        mvc.perform(post(URL).contentType("image/jpeg").content(photo(640, 400, 2))).andExpect(status().isServiceUnavailable());
        when(detector.available()).thenReturn(true);
        mvc.perform(get("/api/photo/status")).andExpect(jsonPath("$.available").value(true));
    }

    @Test void groupsFullPhotoAndRequiresReviewForWeakOrUnsupportedLabels() throws Exception {
        enable();
        when(classifier.classify(anyList())).thenAnswer(call -> {
            List<BufferedImage> faces = call.getArgument(0);
            assertEquals(3, faces.size());
            assertTrue(faces.stream().allMatch(image -> image.getWidth() == 224 && image.getHeight() == 224));
            return List.of(new PhotoClassifier.Prediction("0s", .99, .98),
                    new PhotoClassifier.Prediction("0p", .83, .72), new PhotoClassifier.Prediction("back", .99, .97));
        });
        mvc.perform(post(URL).contentType("image/jpeg").content(photo(640, 400, 3)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.tiles.length()").value(3))
                .andExpect(jsonPath("$.tiles[0].zone").value("hand")).andExpect(jsonPath("$.tiles[0].label").value("0s"))
                .andExpect(jsonPath("$.tiles[0].rect.x").value(30.0 / 640)).andExpect(jsonPath("$.tiles[0].uncertain").value(false))
                .andExpect(jsonPath("$.tiles[1].label").value("0p")).andExpect(jsonPath("$.tiles[1].uncertain").value(true))
                .andExpect(jsonPath("$.tiles[2].uncertain").value(true));
    }

    @Test void handlesEmptyAndCrowdedImagesWithoutRunningClassifier() throws Exception {
        enable();
        mvc.perform(post(URL).contentType("image/jpeg").content(photo(640, 400, 0)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.tiles").isEmpty());
        mvc.perform(post(URL).contentType("image/jpeg").content(photo(640, 400, 33)))
                .andExpect(status().isUnprocessableEntity());
        verify(classifier, never()).classify(anyList());
    }

    @Test void rejectsWrongMediaAndInvalidDimensionsBeforeDetection() throws Exception {
        enable();
        mvc.perform(post(URL).contentType("application/json").content("{}")).andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error").value("请上传 JPEG 照片"));
        for (byte[] bad : List.of(new byte[]{1, 2, 3}, photo(319, 180, 0), photo(2561, 180, 0))) {
            mvc.perform(post(URL).contentType("image/jpeg").content(bad)).andExpect(status().isBadRequest());
        }
        verify(detector, never()).detect(any());
    }

    @Test void boundsFixedLengthAndStreamedUploadsAndRejectsCrossOrigin() throws Exception {
        enable();
        mvc.perform(post(URL).header("Origin", "https://elsewhere.example").contentType("image/jpeg").content("x"))
                .andExpect(status().isForbidden());
        byte[] large = new byte[PhotoRecognition.MAX_BYTES + 1];
        mvc.perform(post(URL).contentType("image/jpeg").content(large)).andExpect(status().isPayloadTooLarge());
        assertEquals(413, assertThrows(ApiException.class, () -> recognition.recognize(new ByteArrayInputStream(large))).status());
        verify(detector, never()).detect(any());
    }
}
