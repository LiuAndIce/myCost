package love.qirin.mycost;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JsPromptResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public final class LedgerActivity extends Activity {
    private static final String HOME = "https://mycost.qirin.love/";
    private static final int PICK = 10, SAVE = 11;
    private WebView ledger;
    private ValueCallback<Uri[]> picker;
    private JsPromptResult exportResult;
    private String exportText;

    private boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && "mycost.qirin.love".equals(uri.getHost()) && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xff183832);
        ledger = new WebView(this);
        setContentView(ledger);
        WebSettings settings = ledger.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " MyCostAndroid/1");
        ledger.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !trusted(request.getUrl());
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && !isFinishing()) new AlertDialog.Builder(LedgerActivity.this)
                    .setMessage("无法连接月迹，请检查网络。")
                    .setPositiveButton("重试", (dialog, which) -> ledger.loadUrl(HOME))
                    .setNegativeButton("关闭", (dialog, which) -> finish()).show();
            }
        });
        ledger.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(intent, PICK); }
                catch (ActivityNotFoundException missing) { picker.onReceiveValue(null); picker = null; }
                return true;
            }
            @Override public boolean onJsPrompt(WebView view, String url, String message, String csv, JsPromptResult result) {
                if (!trusted(Uri.parse(url)) || !message.matches("mycost:export:[0-9]{4}-[0-9]{2}") || csv == null || csv.length() > 5000000 || exportResult != null) { result.cancel(); return true; }
                exportResult = result;
                exportText = csv;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/csv")
                    .putExtra(Intent.EXTRA_TITLE, "月迹-" + message.substring(14) + "-账本.csv");
                try { startActivityForResult(intent, SAVE); }
                catch (ActivityNotFoundException missing) { finishExport("failed"); }
                return true;
            }
        });
        ledger.loadUrl(HOME);
    }

    private void finishExport(String status) {
        exportText = null;
        if (exportResult != null) { exportResult.confirm(status); exportResult = null; }
    }

    @Override protected void onActivityResult(int code, int status, Intent data) {
        super.onActivityResult(code, status, data);
        Uri uri = status == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == PICK && picker != null) {
            picker.onReceiveValue(uri == null ? null : new Uri[]{uri}); picker = null;
        } else if (code == SAVE && exportResult != null) {
            if (uri == null) { finishExport("cancelled"); return; }
            final Uri destination = uri;
            final String text = exportText;
            new Thread(() -> {
                try (OutputStream stream = getContentResolver().openOutputStream(destination, "wt")) {
                    if (stream == null) throw new IOException();
                    stream.write(text.getBytes(StandardCharsets.UTF_8));
                } catch (IOException | RuntimeException error) { runOnUiThread(() -> finishExport("failed")); return; }
                runOnUiThread(() -> finishExport("saved"));
            }).start();
        }
    }

    @Override public void onBackPressed() {
        if (ledger.canGoBack()) ledger.goBack(); else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        finishExport("cancelled");
        ledger.destroy(); super.onDestroy();
    }
}
