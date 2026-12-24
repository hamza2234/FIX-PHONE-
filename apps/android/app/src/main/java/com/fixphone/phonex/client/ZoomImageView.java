package com.fixphone.phonex.client;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Matrix;
import android.graphics.drawable.Drawable;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.widget.ImageView;

/** Pinch to zoom and drag, starting from a fitted view. */
public class ZoomImageView extends ImageView {

    private final Matrix matrix = new Matrix();
    private final ScaleGestureDetector scaleDetector;
    private float lastX;
    private float lastY;

    public ZoomImageView(Context context) {
        this(context, null);
    }

    public ZoomImageView(Context context, AttributeSet attrs) {
        super(context, attrs);
        setScaleType(ScaleType.MATRIX);
        scaleDetector = new ScaleGestureDetector(context,
                new ScaleGestureDetector.SimpleOnScaleGestureListener() {
                    @Override
                    public boolean onScale(ScaleGestureDetector detector) {
                        float factor = detector.getScaleFactor();
                        matrix.postScale(factor, factor, detector.getFocusX(), detector.getFocusY());
                        setImageMatrix(matrix);
                        return true;
                    }
                });
    }

    public void showBitmap(Bitmap bitmap) {
        setImageBitmap(bitmap);
        post(this::fitToView);
    }

    public void fitToView() {
        Drawable drawable = getDrawable();
        if (drawable == null || getWidth() == 0 || getHeight() == 0) return;
        float width = drawable.getIntrinsicWidth();
        float height = drawable.getIntrinsicHeight();
        if (width <= 0 || height <= 0) return;
        float scale = Math.min(getWidth() / width, getHeight() / height);
        matrix.reset();
        matrix.postScale(scale, scale);
        matrix.postTranslate(
                (getWidth() - width * scale) / 2f,
                (getHeight() - height * scale) / 2f);
        setImageMatrix(matrix);
    }

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        scaleDetector.onTouchEvent(event);
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                lastX = event.getX();
                lastY = event.getY();
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!scaleDetector.isInProgress()) {
                    float x = event.getX();
                    float y = event.getY();
                    matrix.postTranslate(x - lastX, y - lastY);
                    setImageMatrix(matrix);
                    lastX = x;
                    lastY = y;
                }
                return true;
            default:
                return true;
        }
    }
}
