package com.titandynamics.titanplannerweb;

import android.os.Bundle;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeLinksPlugin.class);
        super.onCreate(savedInstanceState);
        // there is no server behind the page: what apps/web's answers at /relay/ is answered here
        bridge.setWebViewClient(
            new BridgeWebViewClient(bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    WebResourceResponse relayed = Relay.answer(request);
                    return relayed != null ? relayed : super.shouldInterceptRequest(view, request);
                }
            }
        );
        ServiceWorkerController.getInstance().setServiceWorkerClient(
            new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                    WebResourceResponse relayed = Relay.answer(request);
                    return relayed != null ? relayed : bridge.getLocalServer().shouldInterceptRequest(request);
                }
            }
        );
    }

    /** With links open the page goes on while it is not in front: its heartbeats are what holds off the aircraft's failsafe. */
    @Override
    public void onPause() {
        super.onPause();
        if (LinkService.running && bridge != null) bridge.getWebView().resumeTimers();
    }

    @Override
    public void onStop() {
        super.onStop();
        if (LinkService.running && bridge != null) {
            bridge.getWebView().onResume();
            bridge.getWebView().resumeTimers();
        }
    }
}
