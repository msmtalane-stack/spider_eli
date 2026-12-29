package com.msm.eli;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Downloads and verifies the optional Persian Vosk model in app-private storage. */
public final class EliVoskModelManager {
    private static final String MODEL_URL =
        "https://alphacephei.com/vosk/models/vosk-model-small-fa-0.42.zip";
    private static final String MODEL_NAME = "vosk-model-small-fa-0.42";
    private static final int CONNECT_TIMEOUT_MS = 20000;
    private static final int READ_TIMEOUT_MS = 45000;
    private static final long MAX_ARCHIVE_BYTES = 180L * 1024L * 1024L;
    private static final long MAX_EXTRACTED_BYTES = 320L * 1024L * 1024L;

    public interface ProgressListener {
        void onProgress(int percent);
    }

    private EliVoskModelManager() {}

    public static File modelDirectory(Context context) {
        return new File(context.getFilesDir(), MODEL_NAME);
    }

    public static boolean isInstalled(Context context) {
        File root = modelDirectory(context);
        return new File(root, "am/final.mdl").isFile()
            && new File(root, "conf/model.conf").isFile()
            && new File(root, "graph/phones/word_boundary.int").isFile()
            && new File(root, ".eli-installed").isFile();
    }

    public static void install(Context context, ProgressListener listener) throws IOException {
        if (isInstalled(context)) {
            if (listener != null) listener.onProgress(100);
            return;
        }
        File archive = new File(context.getCacheDir(), MODEL_NAME + ".zip.part");
        File target = modelDirectory(context);
        HttpURLConnection connection = null;
        try {
            URL url = new URL(MODEL_URL);
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "ELI-Android/1.0");
            int status = connection.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK) {
                throw new IOException("دریافت مدل فارسی ناموفق بود؛ کد شبکه: " + status);
            }
            long declaredLength = connection.getContentLengthLong();
            if (declaredLength > MAX_ARCHIVE_BYTES) {
                throw new IOException("حجم فایل مدل از حد ایمن بیشتر است.");
            }
            long received = 0L;
            int lastReportedPercent = -1;
            try (InputStream input = new BufferedInputStream(connection.getInputStream());
                 FileOutputStream fileOutput = new FileOutputStream(archive);
                 BufferedOutputStream output = new BufferedOutputStream(fileOutput)) {
                byte[] buffer = new byte[32768];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    received += count;
                    if (received > MAX_ARCHIVE_BYTES) {
                        throw new IOException("حجم دانلود از حد ایمن بیشتر شد.");
                    }
                    output.write(buffer, 0, count);
                    if (listener != null && declaredLength > 0) {
                        int percent = (int) Math.min(99, received * 100L / declaredLength);
                        if (percent != lastReportedPercent) {
                            lastReportedPercent = percent;
                            listener.onProgress(percent);
                        }
                    }
                }
                output.flush();
            }
            if (received < 1024L * 1024L) {
                throw new IOException("فایل مدل ناقص یا غیرقابل‌خواندن است.");
            }

            deleteRecursively(target);
            if (!target.mkdirs() && !target.isDirectory()) {
                throw new IOException("ساخت پوشه مدل فارسی ممکن نشد.");
            }
            extractSafely(archive, target);
            if (!new File(target, "am/final.mdl").isFile()
                    || !new File(target, "conf/model.conf").isFile()
                    || !new File(target, "graph/phones/word_boundary.int").isFile()) {
                deleteRecursively(target);
                throw new IOException("ساختار مدل فارسی کامل نیست؛ نصب لغو شد.");
            }
            File marker = new File(target, ".eli-installed");
            if (!marker.createNewFile() && !marker.isFile()) {
                deleteRecursively(target);
                throw new IOException("ثبت پایان نصب مدل ممکن نشد.");
            }
            if (listener != null) listener.onProgress(100);
        } finally {
            if (connection != null) connection.disconnect();
            if (archive.exists()) archive.delete();
        }
    }

    private static void extractSafely(File archive, File target) throws IOException {
        String rootPath = target.getCanonicalPath() + File.separator;
        long extractedBytes = 0L;
        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(
                new java.io.FileInputStream(archive)))) {
            ZipEntry entry;
            byte[] buffer = new byte[32768];
            while ((entry = zip.getNextEntry()) != null) {
                String entryName = entry.getName().replace('\\', '/');
                int rootSeparator = entryName.indexOf('/');
                if (rootSeparator >= 0) entryName = entryName.substring(rootSeparator + 1);
                if (entryName.isEmpty()) {
                    zip.closeEntry();
                    continue;
                }
                File outputFile = new File(target, entryName);
                String canonical = outputFile.getCanonicalPath();
                if (!canonical.startsWith(rootPath)) {
                    throw new IOException("مسیر نامعتبر داخل فایل مدل شناسایی شد.");
                }
                if (entry.isDirectory()) {
                    if (!outputFile.mkdirs() && !outputFile.isDirectory()) {
                        throw new IOException("ساخت پوشه مدل ممکن نشد.");
                    }
                } else {
                    File parent = outputFile.getParentFile();
                    if (parent != null && !parent.mkdirs() && !parent.isDirectory()) {
                        throw new IOException("ساخت مسیر فایل مدل ممکن نشد.");
                    }
                    try (FileOutputStream output = new FileOutputStream(outputFile)) {
                        int count;
                        while ((count = zip.read(buffer)) != -1) {
                            extractedBytes += count;
                            if (extractedBytes > MAX_EXTRACTED_BYTES) {
                                throw new IOException("حجم بازشده مدل از حد ایمن بیشتر شد.");
                            }
                            output.write(buffer, 0, count);
                        }
                    }
                }
                zip.closeEntry();
            }
        }
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursively(child);
            }
        }
        file.delete();
    }
}
