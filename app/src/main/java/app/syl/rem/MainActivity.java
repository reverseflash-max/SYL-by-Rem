package app.syl.rem;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.speech.RecognizerIntent;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * A thin Android shell around the cast map.
 *
 * The shell does four things the web layer cannot: keep the library in a
 * real file (atomic saves, so closing the app never loses the cast),
 * photograph a page and read it on the phone, listen for a spoken name,
 * and move backups in and out. It has no internet permission. Nothing
 * here can look up the ending of a book.
 */
public class MainActivity extends Activity {

    private static final int REQUEST_PHOTO = 41;
    private static final int REQUEST_SPEECH = 42;
    private static final int REQUEST_EXPORT = 43;
    private static final int REQUEST_IMPORT = 44;

    private WebView webView;
    private Uri pendingPhotoUri;
    private String pendingBackup;
    private String pendingSharedText;
    private boolean pageReady = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        webView.setBackgroundColor(Color.parseColor("#12211B"));
        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                if (pendingSharedText != null) {
                    deliverSharedText(pendingSharedText);
                    pendingSharedText = null;
                }
            }
        });
        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
        handleShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShareIntent(intent);
    }

    private void handleShareIntent(Intent intent) {
        if (intent == null) return;
        if (Intent.ACTION_SEND.equals(intent.getAction())
                && "text/plain".equals(intent.getType())) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.trim().isEmpty()) {
                if (pageReady) deliverSharedText(text);
                else pendingSharedText = text;
            }
        }
    }

    private void deliverSharedText(String text) {
        callJs("window.onSharedText && window.onSharedText(" + JSONObject.quote(text) + ")");
    }

    private void callJs(String script) {
        runOnUiThread(() -> webView.evaluateJavascript(script, null));
    }

    @Override
    public void onBackPressed() {
        webView.evaluateJavascript(
                "window.onAndroidBack ? window.onAndroidBack() : false",
                value -> {
                    if (!"true".equals(value)) finish();
                });
    }

    /* ---------- library file ---------- */

    private File libraryFile() {
        return new File(getFilesDir(), "library.json");
    }

    private synchronized String loadLibrary() {
        File file = libraryFile();
        if (!file.exists()) return "";
        try (InputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return "";
        }
    }

    private synchronized void saveLibrary(String json) {
        File file = libraryFile();
        File temp = new File(getFilesDir(), "library.json.tmp");
        try (OutputStream out = new FileOutputStream(temp)) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (Exception e) {
            return;
        }
        // Atomic replace: a crash mid-save leaves the old library intact.
        if (!temp.renameTo(file)) {
            try (OutputStream out = new FileOutputStream(file)) {
                out.write(json.getBytes(StandardCharsets.UTF_8));
            } catch (Exception ignored) {
            }
        }
    }

    /* ---------- camera and on-device text reading ---------- */

    private void photographPage() {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, "syl-page-" + System.currentTimeMillis() + ".jpg");
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        pendingPhotoUri = getContentResolver().insert(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        if (pendingPhotoUri != null) {
            intent.putExtra(MediaStore.EXTRA_OUTPUT, pendingPhotoUri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        }
        try {
            startActivityForResult(intent, REQUEST_PHOTO);
        } catch (Exception e) {
            callJs("window.onPagePhotoCancelled && window.onPagePhotoCancelled()");
        }
    }

    private void readPhotographedPage() {
        if (pendingPhotoUri == null) {
            callJs("window.onPagePhotoCancelled && window.onPagePhotoCancelled()");
            return;
        }
        final Uri uri = pendingPhotoUri;
        pendingPhotoUri = null;
        new Thread(() -> {
            Bitmap bitmap = null;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                bitmap = BitmapFactory.decodeStream(in);
            } catch (Exception ignored) {
            }
            if (bitmap == null) {
                callJs("window.onPagePhoto && window.onPagePhoto({text:''})");
                return;
            }
            Bitmap upright = rotateToUpright(bitmap, uri);
            String imageDataUrl = thumbnailDataUrl(upright);
            InputImage image = InputImage.fromBitmap(upright, 0);
            TextRecognizer recognizer =
                    TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            recognizer.process(image)
                    .addOnSuccessListener(result -> {
                        try {
                            JSONObject payload = new JSONObject();
                            payload.put("text", result.getText());
                            payload.put("image", imageDataUrl);
                            callJs("window.onPagePhoto && window.onPagePhoto("
                                    + JSONObject.quote(payload.toString()) + ")");
                        } catch (Exception e) {
                            callJs("window.onPagePhoto && window.onPagePhoto({text:''})");
                        }
                        recognizer.close();
                        deletePhoto(uri);
                    })
                    .addOnFailureListener(e -> {
                        callJs("window.onPagePhoto && window.onPagePhoto({text:''})");
                        recognizer.close();
                        deletePhoto(uri);
                    });
        }).start();
    }

    private Bitmap rotateToUpright(Bitmap bitmap, Uri uri) {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            android.media.ExifInterface exif = new android.media.ExifInterface(in);
            int orientation = exif.getAttributeInt(
                    android.media.ExifInterface.TAG_ORIENTATION,
                    android.media.ExifInterface.ORIENTATION_NORMAL);
            int degrees = 0;
            if (orientation == android.media.ExifInterface.ORIENTATION_ROTATE_90) degrees = 90;
            else if (orientation == android.media.ExifInterface.ORIENTATION_ROTATE_180) degrees = 180;
            else if (orientation == android.media.ExifInterface.ORIENTATION_ROTATE_270) degrees = 270;
            if (degrees == 0) return bitmap;
            android.graphics.Matrix matrix = new android.graphics.Matrix();
            matrix.postRotate(degrees);
            return Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), matrix, true);
        } catch (Exception e) {
            return bitmap;
        }
    }

    private String thumbnailDataUrl(Bitmap bitmap) {
        try {
            int maxWidth = 900;
            Bitmap scaled = bitmap;
            if (bitmap.getWidth() > maxWidth) {
                int height = Math.round(bitmap.getHeight() * (maxWidth / (float) bitmap.getWidth()));
                scaled = Bitmap.createScaledBitmap(bitmap, maxWidth, height, true);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            scaled.compress(Bitmap.CompressFormat.JPEG, 72, out);
            return "data:image/jpeg;base64,"
                    + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    private void deletePhoto(Uri uri) {
        // The page was for reading names, not for the gallery.
        try {
            getContentResolver().delete(uri, null, null);
        } catch (Exception ignored) {
        }
    }

    /* ---------- speech ---------- */

    private void listen() {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT,
                "Say a name, or how two people connect");
        try {
            startActivityForResult(intent, REQUEST_SPEECH);
        } catch (Exception e) {
            callJs("window.onSpokenCancelled && window.onSpokenCancelled()");
        }
    }

    /* ---------- backup in and out ---------- */

    private void exportBackup(String json) {
        pendingBackup = json;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, "syl-backup.json");
        try {
            startActivityForResult(intent, REQUEST_EXPORT);
        } catch (Exception e) {
            pendingBackup = null;
        }
    }

    private void pickBackup() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        try {
            startActivityForResult(intent, REQUEST_IMPORT);
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_PHOTO) {
            if (resultCode == RESULT_OK) readPhotographedPage();
            else {
                if (pendingPhotoUri != null) deletePhoto(pendingPhotoUri);
                pendingPhotoUri = null;
                callJs("window.onPagePhotoCancelled && window.onPagePhotoCancelled()");
            }
        } else if (requestCode == REQUEST_SPEECH) {
            ArrayList<String> results = data == null ? null
                    : data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (resultCode == RESULT_OK && results != null && !results.isEmpty()) {
                callJs("window.onSpoken && window.onSpoken("
                        + JSONObject.quote(results.get(0)) + ")");
            } else {
                callJs("window.onSpokenCancelled && window.onSpokenCancelled()");
            }
        } else if (requestCode == REQUEST_EXPORT) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null
                    && pendingBackup != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    if (out != null) out.write(pendingBackup.getBytes(StandardCharsets.UTF_8));
                } catch (Exception ignored) {
                }
            }
            pendingBackup = null;
        } else if (requestCode == REQUEST_IMPORT) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                new Thread(() -> {
                    try (InputStream in = getContentResolver().openInputStream(data.getData())) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] buffer = new byte[8192];
                        int read;
                        while (in != null && (read = in.read(buffer)) != -1) {
                            out.write(buffer, 0, read);
                        }
                        String text = out.toString(StandardCharsets.UTF_8.name());
                        callJs("window.onBackupImported && window.onBackupImported("
                                + JSONObject.quote(text) + ")");
                    } catch (Exception e) {
                        callJs("window.onBackupImported && window.onBackupImported('')");
                    }
                }).start();
            }
        }
    }

    /* ---------- the bridge the web layer talks to ---------- */

    public class Bridge {
        @JavascriptInterface
        public String load() {
            return loadLibrary();
        }

        @JavascriptInterface
        public void save(String json) {
            saveLibrary(json);
        }

        @JavascriptInterface
        public void photographPage() {
            runOnUiThread(MainActivity.this::photographPage);
        }

        @JavascriptInterface
        public void listen() {
            runOnUiThread(MainActivity.this::listen);
        }

        @JavascriptInterface
        public void shareBackup(String json) {
            runOnUiThread(() -> exportBackup(json));
        }

        @JavascriptInterface
        public void pickBackup() {
            runOnUiThread(MainActivity.this::pickBackup);
        }

        @JavascriptInterface
        public void setMaterial(String material) {
            runOnUiThread(() -> {
                int colour;
                boolean lightBars = false;
                switch (material == null ? "" : material) {
                    case "ink":
                        colour = Color.parseColor("#10141C");
                        break;
                    case "oxblood":
                        colour = Color.parseColor("#241417");
                        break;
                    case "paper":
                        colour = Color.parseColor("#E9E7DE");
                        lightBars = true;
                        break;
                    default:
                        colour = Color.parseColor("#12211B");
                }
                getWindow().setStatusBarColor(colour);
                getWindow().setNavigationBarColor(colour);
                int flags = getWindow().getDecorView().getSystemUiVisibility();
                if (lightBars) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                } else {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                }
                getWindow().getDecorView().setSystemUiVisibility(flags);
                webView.setBackgroundColor(colour);
            });
        }
    }
}
