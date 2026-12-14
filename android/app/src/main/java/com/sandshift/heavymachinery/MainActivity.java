package com.sandshift.heavymachinery;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;

public class MainActivity extends Activity {
  private WebView web;
  private AdView adView;
  private FrameLayout root;
  private boolean adsRequested = false;

  @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    getWindow().setBackgroundDrawableResource(R.color.boot);

    root = new FrameLayout(this);
    root.setBackgroundColor(Color.rgb(13, 16, 21));

    web = new WebView(this);
    web.setBackgroundColor(Color.rgb(13, 16, 21));
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setTextZoom(100);
    web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
    web.setOverScrollMode(View.OVER_SCROLL_NEVER);
    web.setWebViewClient(
        new WebViewClient() {
          @Override
          public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null || !"app.local".equals(u.getHost())) return null;
            String path = u.getPath();
            if (path == null || path.equals("/")) path = "/index.html";
            try {
              InputStream in = getAssets().open(path.substring(1));
              return new WebResourceResponse(mimeFor(path), null, 200, "OK", null, in);
            } catch (IOException e) {
              return new WebResourceResponse(
                  "text/plain", "utf-8", 404, "Not Found", null,
                  new ByteArrayInputStream("not found".getBytes()));
            }
          }
        });
    web.addJavascriptInterface(new AdsBridge(), "NativeAds");
    FrameLayout.LayoutParams webLp =
        new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    root.addView(web, webLp);

    adView = new AdView(this);
    adView.setAdUnitId("ca-app-pub-3940256099942544/6300978111");
    adView.setAdSize(AdSize.BANNER);
    FrameLayout.LayoutParams adLp =
        new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    adLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
    adView.setVisibility(View.GONE);
    root.addView(adView, adLp);
    adView.setAdListener(
        new AdListener() {
          @Override
          public void onAdLoaded() {
            adView.setVisibility(View.VISIBLE);
            adView.post(
                new Runnable() {
                  @Override
                  public void run() {
                    reportAdHeight();
                  }
                });
          }

          @Override
          public void onAdFailedToLoad(LoadAdError error) {
            adView.setVisibility(View.GONE);
            reportAdHeight();
          }
        });

    setContentView(root);
    hideSystemBars();
    MobileAds.initialize(this, status -> {});
    web.loadUrl("https://app.local/index.html");
  }

  private static String mimeFor(String path) {
    if (path.endsWith(".html")) return "text/html";
    if (path.endsWith(".js") || path.endsWith(".mjs")) return "application/javascript";
    if (path.endsWith(".css")) return "text/css";
    if (path.endsWith(".json")) return "application/json";
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
    if (path.endsWith(".svg")) return "image/svg+xml";
    if (path.endsWith(".woff2")) return "font/woff2";
    return "application/octet-stream";
  }

  // tell the page how much of the bottom the banner takes, so the HUD never sits under it
  private void reportAdHeight() {
    if (web == null) return;
    int px = 0;
    if (adView != null && adView.getVisibility() == View.VISIBLE) {
      px = adView.getHeight();
    }
    DisplayMetrics dm = getResources().getDisplayMetrics();
    float cssPx = px / dm.density;
    web.evaluateJavascript("window.__setAdHeight && window.__setAdHeight(" + (int) cssPx + ")", null);
  }

  private void hideSystemBars() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      WindowInsetsController c = getWindow().getInsetsController();
      if (c != null) {
        c.hide(WindowInsets.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
      }
    } else {
      getWindow()
          .getDecorView()
          .setSystemUiVisibility(
              View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                  | View.SYSTEM_UI_FLAG_FULLSCREEN
                  | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                  | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                  | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                  | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) hideSystemBars();
  }

  class AdsBridge {
    @JavascriptInterface
    public void showBanner(int on) {
      runOnUiThread(
          () -> {
            if (on == 1) {
              adView.setVisibility(View.VISIBLE);
              if (!adsRequested) {
                adsRequested = true;
                adView.loadAd(new AdRequest.Builder().build());
              }
              reportAdHeight();
            } else {
              adView.setVisibility(View.GONE);
              reportAdHeight();
            }
          });
    }

    @JavascriptInterface
    public void hideBanner() {
      showBanner(0);
    }
  }

  @Override
  public void onBackPressed() {
    if (web != null) {
      web.evaluateJavascript(
          "(function(){ if (window.__api) { var s = window.__api.state(); if (s.mode === 'play') { window.__api.pause(true); return 'paused'; } if (s.mode === 'home') return 'home'; window.__api.home(); return 'home'; } return 'none'; })()",
          value -> {
            if (value != null && value.contains("home")) {
              moveTaskToBack(true);
            }
          });
    }
  }

  @Override
  protected void onPause() {
    if (adView != null) adView.pause();
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (adView != null) adView.resume();
    hideSystemBars();
  }

  @Override
  protected void onDestroy() {
    if (adView != null) adView.destroy();
    if (web != null) web.destroy();
    super.onDestroy();
  }
}
