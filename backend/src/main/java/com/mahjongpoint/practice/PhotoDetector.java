package com.mahjongpoint.practice;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import com.mahjongpoint.practice.PhotoGeometry.Box;
import jakarta.annotation.PreDestroy;
import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class PhotoDetector {
    private static final int SIZE = 640;
    private static final int PIXELS = SIZE * SIZE;
    private static final long[] INPUT = {1, 3, SIZE, SIZE};
    private final OrtSession session;

    record Detection(Box box, float score) {}

    public PhotoDetector(@Value("${photo.detector-path:}") String path) {
        session = PhotoModel.open(path, "Mahjong YOLO detector", "images", INPUT, "output0", new long[]{1, 41, 8400}, null);
    }

    boolean available() { return session != null; }

    List<Detection> detect(BufferedImage image) throws OrtException {
        double scale = (double) SIZE / Math.max(image.getWidth(), image.getHeight());
        int w = (int) Math.round(image.getWidth() * scale), h = (int) Math.round(image.getHeight() * scale);
        int left = (SIZE - w) / 2, top = (SIZE - h) / 2;
        BufferedImage square = new BufferedImage(SIZE, SIZE, BufferedImage.TYPE_INT_RGB);
        var graphics = square.createGraphics();
        try {
            graphics.setColor(new Color(114, 114, 114));
            graphics.fillRect(0, 0, SIZE, SIZE);
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            graphics.drawImage(image, left, top, w, h, null);
        } finally { graphics.dispose(); }

        int[] pixels = square.getRGB(0, 0, SIZE, SIZE, null, 0, SIZE);
        float[] input = new float[3 * PIXELS];
        for (int i = 0; i < PIXELS; i++) {
            input[i] = (pixels[i] >> 16 & 255) / 255f;
            input[PIXELS + i] = (pixels[i] >> 8 & 255) / 255f;
            input[2 * PIXELS + i] = (pixels[i] & 255) / 255f;
        }
        try (var tensor = OnnxTensor.createTensor(OrtEnvironment.getEnvironment(), FloatBuffer.wrap(input), INPUT);
             var result = session.run(Map.of("images", tensor))) {
            var output = ((float[][][]) result.get(0).getValue())[0];
            return decode(output, image.getWidth(), image.getHeight(), left, top, scale);
        }
    }

    // The detector's class scores locate tiles only. HaseLab assigns every face label.
    static List<Detection> decode(float[][] output, int width, int height, int left, int top, double scale) {
        List<Detection> candidates = new ArrayList<>();
        for (int i = 0; i < output[0].length; i++) {
            float score = 0;
            for (int c = 4; c < output.length; c++) score = Math.max(score, output[c][i]);
            if (!(score >= .45f && score <= 1)) continue;
            double cx = (output[0][i] - left) / scale, cy = (output[1][i] - top) / scale;
            double halfW = output[2][i] / (2 * scale), halfH = output[3][i] / (2 * scale);
            int x = (int) Math.round(Math.max(0, cx - halfW)), y = (int) Math.round(Math.max(0, cy - halfH));
            int w = (int) Math.round(Math.min(width, cx + halfW)) - x;
            int h = (int) Math.round(Math.min(height, cy + halfH)) - y;
            if (w >= 12 && h >= 18 && y > 0 && y + h < height && w >= .4 * h && w <= 1.65 * h) {
                candidates.add(new Detection(new Box(x, y, w, h), score));
            }
        }
        candidates.sort(Comparator.comparingDouble(Detection::score).reversed());
        List<Detection> kept = new ArrayList<>();
        for (Detection next : candidates) {
            if (kept.stream().noneMatch(other -> overlaps(next.box, other.box))) kept.add(next);
            if (kept.size() >= 100) break;
        }
        return kept;
    }

    // Snap YOLO boxes to the bright face boundaries so adjacent tiles don't share ink.
    // Retain undetected faces (white dragons in particular), but discard the smaller tiles in distant trays.
    static List<Box> refine(List<Detection> detected, List<Box> contours) {
        List<Box> result = new ArrayList<>();
        int[] heights = contours.stream().mapToInt(Box::h).sorted().toArray();
        for (Detection detection : detected) {
            Box box = detection.box;
            if (heights.length >= 3) {
                int typical = heights[heights.length / 2];
                if (box.h() < typical * .75 || box.h() > typical * 1.65) continue;
            }
            // A single connected contour can span two tiles. Keep both detector boxes in that case.
            Box face = contours.stream().filter(c -> overlaps(box, c) && c.w() < box.w() * 1.6)
                    .min(Comparator.comparingDouble(c -> Math.abs(c.x() + c.w() * .5 - box.x() - box.w() * .5)))
                    .orElse(box);
            if (result.stream().noneMatch(other -> overlaps(other, face))) result.add(face);
        }
        for (Box contour : contours) {
            if (result.stream().noneMatch(other -> overlaps(other, contour))) result.add(contour);
        }
        return result;
    }

    private static boolean overlaps(Box a, Box b) {
        int w = Math.min(a.x() + a.w(), b.x() + b.w()) - Math.max(a.x(), b.x());
        int h = Math.min(a.y() + a.h(), b.y() + b.h()) - Math.max(a.y(), b.y());
        return w > 0 && h > 0 && w * h >= .55 * Math.min(a.w() * a.h(), b.w() * b.h());
    }

    @PreDestroy
    void close() throws OrtException { if (session != null) session.close(); }
}
