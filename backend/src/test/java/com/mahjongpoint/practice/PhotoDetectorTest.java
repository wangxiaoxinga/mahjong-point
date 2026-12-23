package com.mahjongpoint.practice;

import com.mahjongpoint.practice.PhotoDetector.Detection;
import com.mahjongpoint.practice.PhotoGeometry.Box;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PhotoDetectorTest {
    @Test void removesPaddingAndDuplicatesAcrossClasses() {
        float[][] grid = new float[41][3];
        grid[0] = new float[]{100, 101, 300};
        grid[1] = new float[]{300, 302, 40};
        grid[2] = new float[]{50, 50, 40};
        grid[3] = new float[]{60, 60, 50};
        grid[4][0] = .65f;
        grid[7][1] = .9f;
        grid[40][2] = .8f;
        assertEquals(List.of(new Detection(new Box(152, 224, 100, 120), .9f)),
                PhotoDetector.decode(grid, 1280, 640, 0, 160, .5));
    }

    @Test void keepsPreciseBoundariesAndAddsMissingNeighborsButNotBackground() {
        var faces = List.of(new Box(10, 160, 45, 60), new Box(56, 160, 45, 60), new Box(102, 160, 45, 60));
        var missing = new Box(149, 160, 44, 59);
        var hits = List.of(new Detection(new Box(8, 158, 54, 65), .93f), new Detection(missing, .78f),
                new Detection(new Box(100, 10, 22, 30), .85f));
        var result = PhotoDetector.refine(hits, faces);
        assertEquals(4, result.size());
        assertTrue(result.containsAll(faces));
        assertTrue(result.contains(missing));
    }

    @Test void separateDetectionsTakePriorityOverAMergedContour() {
        var left = new Box(10, 50, 42, 70);
        var right = new Box(52, 50, 42, 70);
        var hits = List.of(new Detection(left, .91f), new Detection(right, .89f));
        assertEquals(List.of(left, right), PhotoDetector.refine(hits, List.of(new Box(10, 50, 84, 70))));
    }

    @Test void confidenceAndClassOrderComeFromHaseLab() {
        float[] logits = new float[39];
        logits[3] = 10;
        var unsupported = PhotoClassifier.prediction(logits);
        assertEquals("0z", unsupported.label());
        assertTrue(unsupported.uncertain());
        logits[2] = 10.01f;
        var close = PhotoClassifier.prediction(logits);
        assertEquals("0s", close.label());
        assertTrue(close.uncertain());
        logits[2] = 20;
        assertFalse(PhotoClassifier.prediction(logits).uncertain());
    }
}
