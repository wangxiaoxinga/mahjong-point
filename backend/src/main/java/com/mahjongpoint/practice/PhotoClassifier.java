package com.mahjongpoint.practice;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import jakarta.annotation.PreDestroy;
import java.awt.image.BufferedImage;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class PhotoClassifier {
    static final int SIZE = 224;
    private static final int PIXELS = SIZE * SIZE;
    private static final int BATCH_SIZE = 8;
    private static final String CLASSES = "0m,0p,0s,0z,1m,1p,1s,1z,2m,2p,2s,2z,3m,3p,3s,3z,"
            + "4m,4p,4s,4z,5m,5p,5s,5z,6m,6p,6s,6z,7m,7p,7s,7z,8m,8p,8s,9m,9p,9s,back";
    private static final String[] LABELS = CLASSES.split(",");
    private static final float[] MEAN = {.485f, .456f, .406f};
    private static final float[] STDDEV = {.229f, .224f, .225f};
    private final OrtSession session;

    record Prediction(String label, double confidence, double margin) {
        boolean uncertain() {
            return label.equals("back") || label.equals("0z") || confidence < .85 || margin < .20;
        }
    }

    public PhotoClassifier(@Value("${photo.model-path:}") String path) {
        session = PhotoModel.open(path, "HaseLab photo classifier", "faces", new long[]{-1, 3, SIZE, SIZE},
                "logits", new long[]{-1, LABELS.length}, CLASSES);
    }

    boolean available() { return session != null; }

    List<Prediction> classify(List<BufferedImage> faces) throws OrtException {
        var predictions = new ArrayList<Prediction>(faces.size());
        for (int start = 0; start < faces.size(); start += BATCH_SIZE) {
            int count = Math.min(BATCH_SIZE, faces.size() - start);
            var rgb = new float[count * 3 * PIXELS];
            for (int i = 0; i < count; i++) writeFace(faces.get(start + i), rgb, i * 3 * PIXELS);
            try (var input = OnnxTensor.createTensor(OrtEnvironment.getEnvironment(), FloatBuffer.wrap(rgb), new long[]{count, 3, SIZE, SIZE});
                 var result = session.run(Map.of("faces", input))) {
                var batch = (float[][]) result.get(0).getValue();
                for (float[] logits : batch) predictions.add(prediction(logits));
            }
        }
        return predictions;
    }

    private static void writeFace(BufferedImage face, float[] rgb, int offset) {
        int[] pixels = face.getRGB(0, 0, SIZE, SIZE, null, 0, SIZE);
        for (int channel = 0; channel < 3; channel++) {
            int shift = (2 - channel) * 8;
            for (int pixel = 0; pixel < PIXELS; pixel++) {
                rgb[offset + channel * PIXELS + pixel] = (((pixels[pixel] >> shift & 255) / 255f) - MEAN[channel]) / STDDEV[channel];
            }
        }
    }

    static Prediction prediction(float[] logits) {
        int best = 0;
        for (int i = 1; i < logits.length; i++) if (logits[i] > logits[best]) best = i;
        double sum = 1, runnerUp = 0;
        for (int i = 0; i < logits.length; i++) {
            if (i == best) continue;
            double weight = Math.exp(logits[i] - logits[best]);
            sum += weight;
            runnerUp = Math.max(runnerUp, weight);
        }
        if (!Double.isFinite(sum)) throw new ApiException(503, "牌面分类结果无效，请重试");
        return new Prediction(LABELS[best], 1 / sum, (1 - runnerUp) / sum);
    }

    @PreDestroy
    void close() throws OrtException { if (session != null) session.close(); }
}
