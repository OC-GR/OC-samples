package dev.oc.demo;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebBackForwardList;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public final class DemoActivity extends Activity {
    private static final String CLIENT_PATH = "/android/";
    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        int port = getIntent().getIntExtra("port", 18850);
        if (port < 1 || port > 65535) port = 18850;
        String origin = "http://localhost:" + port;
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        WebView.setWebContentsDebuggingEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return request.isForMainFrame() && (!origin.equals(url.getScheme() + "://" + url.getAuthority())
                    || !CLIENT_PATH.equals(url.getPath()));
            }
        });
        setContentView(web);
        WebBackForwardList restored = saved == null ? null : web.restoreState(saved);
        if (restored == null || restored.getCurrentItem() == null
            || !CLIENT_PATH.equals(Uri.parse(restored.getCurrentItem().getUrl()).getPath())) {
            web.loadUrl(origin + CLIENT_PATH);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }
}
