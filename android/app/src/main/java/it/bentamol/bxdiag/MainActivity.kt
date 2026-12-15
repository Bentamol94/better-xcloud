package it.bentamol.bxdiag

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : Activity() {

    companion object {
        const val SITE_CLASSIC = "https://www.xbox.com/play"
        const val SITE_NEW = "https://play.xbox.com"
    }

    private lateinit var webView: WebView
    private lateinit var logView: TextView
    private lateinit var logScroll: ScrollView
    private lateinit var logPanel: LinearLayout
    private val logLines = ArrayList<String>()
    private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.ITALY)
    private var userScript: String = ""
    private var documentStartSupported = false
    @Volatile private var onAuthPage = false

    // Pagine di accesso Microsoft: l'app non registra nulla mentre sei lì
    private val authUrl = Regex(
        "(?i)^https?://([^/]*\\.)?(login\\.live\\.com|login\\.microsoftonline\\.com|login\\.microsoft\\.com|account\\.live\\.com|account\\.microsoft\\.com|[^/]*auth\\.xboxlive\\.com)(/|$)" +
        "|(?i)^https?://[^/]+/[^?#]*(/auth/|/oauth|/msa(/|$)|/login|/signin|/logout)"
    )

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        userScript = try {
            assets.open("better-xcloud.user.js").bufferedReader().use { it.readText() }
        } catch (e: Exception) {
            ""
        }

        val root = FrameLayout(this)
        root.setBackgroundColor(Color.BLACK)

        webView = WebView(this)
        root.addView(webView, FrameLayout.LayoutParams(-1, -1))

        logView = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 11f
            typeface = android.graphics.Typeface.MONOSPACE
            setPadding(24, 24, 24, 24)
            setTextIsSelectable(true)
        }
        logScroll = ScrollView(this).apply { addView(logView) }

        val buttons = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            addView(panelButton("Sito classico") { openSite(SITE_CLASSIC) })
            addView(panelButton("Sito nuovo") { openSite(SITE_NEW) })
            addView(panelButton("USER AGENT") { showUserAgentMenu() })
            addView(panelButton("Copia log") { copyLog() })
            addView(panelButton("Chiudi") { toggleLog() })
        }

        logPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.argb(220, 0, 0, 0))
            visibility = View.GONE
            setPadding(16, 16, 16, 16)
            addView(buttons)
            addView(logScroll, LinearLayout.LayoutParams(-1, 0, 1f))
        }
        root.addView(logPanel, FrameLayout.LayoutParams(-1, -1))

        val diagButton = Button(this).apply {
            text = "DIAG"
            textSize = 10f
            alpha = 0.6f
            setOnClickListener { toggleLog() }
            setOnLongClickListener { copyLog(); true }
        }
        root.addView(
            diagButton,
            FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.END).apply {
                topMargin = 8
                rightMargin = 8
            }
        )

        setContentView(root)
        goFullscreen()

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)


        val engine = WebViewCompat.getCurrentWebViewPackage(this)
        addLog("WEBVIEW ENGINE: " +
            (engine?.packageName ?: "unknown") + " " +
            (engine?.versionName ?: "unknown"))
        addLog("ANDROID SDK: " + android.os.Build.VERSION.SDK_INT)

        webView.settings.apply {
            userAgentString = selectedUserAgent()

            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportMultipleWindows(false)
        }

        if (userScript.isEmpty()) {
            addLog("ERRORE: script Better xCloud non trovato nell'app")
        } else if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(webView, userScript, setOf("https://www.xbox.com"))
            WebViewCompat.addDocumentStartJavaScript(webView, """

(() => {
    if (location.hostname !== 'play.xbox.com') return;
    if (location.pathname.startsWith('/auth')) return;
    if (window.__diag08) return;
    window.__diag08 = true;

    const log = (label, data) =>
        console.info('[GTA6 Diagnostic] ' + label,
                     JSON.stringify(data));

    log('Standalone v0.12', {
        host: location.hostname, ua: navigator.userAgent
    });



    async function inspectAdvanced() {
        if (location.pathname.startsWith('/auth')) return;

        const ua = navigator.userAgentData;

        if (ua && ua.getHighEntropyValues) {
            try {
                const values = await ua.getHighEntropyValues([
                    'architecture',
                    'bitness',
                    'platformVersion',
                    'fullVersionList',
                    'wow64'
                ]);

                if (location.pathname.startsWith('/auth')) return;

                log('CLIENT HINTS', values);
            } catch {
                log('CLIENT HINTS', {
                    available: false
                });
            }
        }

        log('RUNTIME CHECK', {
            platform: navigator.platform,
            vendor: navigator.vendor,
            language: navigator.language,
            webAssembly: typeof WebAssembly !== 'undefined',
            webSocket: typeof WebSocket !== 'undefined',
            gamepad: typeof navigator.getGamepads === 'function',
            pointerLock: 'pointerLockElement' in document,
            touchPoints: navigator.maxTouchPoints,
            tizen: typeof window.tizen !== 'undefined',
            webapis: typeof window.webapis !== 'undefined'
        });
    }

    inspectAdvanced();

    function inspectDevice() {
        const ua = navigator.userAgentData;

        log('DEVICE CHECK', {
            platform: navigator.platform,
            userAgent: navigator.userAgent,
            vendor: navigator.vendor,
            mobile: ua?.mobile ?? null,
            uaPlatform: ua?.platform ?? null,
            brands: ua?.brands ?? [],
            touchPoints: navigator.maxTouchPoints,
            tizen: typeof window.tizen !== 'undefined',
            webapis: typeof window.webapis !== 'undefined',
            samsung: typeof window.samsung !== 'undefined',
            webOS: typeof window.webOS !== 'undefined',
            webRTC: typeof RTCPeerConnection !== 'undefined',
            mediaSource: typeof MediaSource !== 'undefined',
            secureContext: window.isSecureContext
        });
    }

    let lastScreen = '';

    function inspectScreen() {
        if (location.pathname.startsWith('/auth')) return;

        const body = document.body?.innerText || '';

        const checks = [
            ['UPDATE_REQUIRED', /aggiornamento necessario|update required/i],
            ['UNSUPPORTED_VERSION', /versione non.+supportata|version is no longer supported/i],
            ['DEVICE_RESTRICTED', /not playable on this device/i],
            ['SESSION_FAILED', /couldn.t start your game streaming session/i]
        ];

        const found = checks
            .filter(item => item[1].test(body))
            .map(item => item[0])
            .join(',');

        if (found && found !== lastScreen) {
            log('COMPATIBILITY SCREEN', {
                result: found,
                elapsedMs: Math.round(performance.now())
            });
        }

        lastScreen = found;
    }

    inspectDevice();

    window.addEventListener('load', () => {
        inspectDevice();
        inspectScreen();
    });

    setInterval(inspectScreen, 2000);

    window.addEventListener('error', event => {
        if (location.pathname.startsWith('/auth')) return;
        log('CLIENT ERROR', {
            type: event.error?.name || 'Unknown',
            line: event.lineno || 0
        });
    });

    window.addEventListener('unhandledrejection', event => {
        if (location.pathname.startsWith('/auth')) return;
        log('CLIENT REJECTION', {
            type: event.reason?.name || 'Unknown'
        });
    });

    function report(raw, method, status, start) {
        try {
            if (location.pathname.startsWith('/auth')) return;
            const u = new URL(raw, location.href);
            if (!/(^|\.)(xbox\.com|xboxlive\.com|xboxservices\.com|gamepass\.com|playfabapi\.com)$/.test(u.hostname)) return;
            const session = /session|stream|configuration|\/ice/i.test(u.pathname);
            log('NETWORK', {
                host: u.hostname,
                category: session ? 'streaming' :
                    /version|compatibility|device|configuration/i.test(u.pathname)
                    ? 'compatibility' : 'service',
                method,
                status,
                ms: Math.round(performance.now() - start)
            });
        } catch {}
    }

    const originalFetch = window.fetch;
    window.fetch = function(input, init) {
        const start = performance.now();
        const raw = input instanceof Request
            ? input.url : String(input);
        const method = init?.method ||
            (input instanceof Request ? input.method : 'GET');

        return originalFetch.apply(this, arguments).then(
            response => {
                report(raw, method, response.status, start);
                return response;
            },
            error => {
                report(raw, method, 0, start);
                throw error;
            }
        );
    };

    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function(method, url) {
        this.__diagRequest = {method, url};
        return open.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function() {
        const start = performance.now();
        const req = this.__diagRequest;
        if (req) {
            this.addEventListener('loadend', () => {
                report(req.url, req.method, this.status, start);
            }, {once: true});
        }
        return send.apply(this, arguments);
    };
})();

""", setOf("https://play.xbox.com"))
documentStartSupported = true
            addLog("Script caricato all'avvio pagina (${userScript.length / 1024} KB)")
        } else {
            addLog("Avviso: WebView vecchia, lo script viene caricato in ritardo")
        }

        webView.webViewClient = object : WebViewClient() {
            // File JSON di Better xCloud serviti dall'app invece che da GitHub
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                return localJson(request) ?: super.shouldInterceptRequest(view, request)
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                onAuthPage = authUrl.containsMatchIn(url)
                addLog(if (onAuthPage) "Pagina di accesso: log in pausa" else "Pagina: ${sanitize(url)}")
                if (!documentStartSupported && userScript.isNotEmpty() &&
                    (url.startsWith("https://www.xbox.com") || url.startsWith("https://play.xbox.com"))
                ) {
                    view.evaluateJavascript(userScript, null)
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                if (onAuthPage) return super.onConsoleMessage(msg)
                val text = sanitize(msg.message())
                val isDiag = text.contains("GTA6 Diagnostic")
                val isError = msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR
                if (isDiag || isError) {
                    val level = if (isError) "ERR" else msg.messageLevel().name.take(4)
                    addLog("$level $text (${msg.sourceId().substringBefore('#').substringBefore('?').substringAfterLast('/')}:${msg.lineNumber()})")
                }
                return super.onConsoleMessage(msg)
            }
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(SITE_CLASSIC)
        }
    }

    // raw.githubusercontent.com/redphx/better-xcloud/<commit o refs/heads/gh-pages>/<file>
    private val ghPagesUrl = Regex("^https://raw\\.githubusercontent\\.com/redphx/better-xcloud/(?:refs/heads/gh-pages|[0-9a-f]{40})/(translations/it-IT\\.json|local-co-op/ids\\.json)$")
    private val loggedLocal = HashSet<String>()

    private fun localJson(request: WebResourceRequest): WebResourceResponse? {
        if (request.method != "GET") return null
        val match = ghPagesUrl.find(request.url.toString()) ?: return null
        val file = match.groupValues[1]
        return try {
            val stream = assets.open("gh-pages/$file")
            if (loggedLocal.add(file)) addLog("JSON locale: $file")
            WebResourceResponse("application/json", "utf-8", 200, "OK",
                mapOf(
                    "Access-Control-Allow-Origin" to "*",
                    "Cache-Control" to "no-cache",
                ),
                stream
            )
        } catch (e: Exception) {
            null // file non presente nell'app: si usa GitHub
        }
    }

    private fun panelButton(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        textSize = 11f
        isAllCaps = false
        setOnClickListener { action() }
    }

    private fun openSite(url: String) {
        addLog("Apro: $url")
        webView.loadUrl(url)
        logPanel.visibility = View.GONE
    }

    // Toglie parametri degli URL, token, email e indirizzi IP dai messaggi
    private fun sanitize(input: String): String {
        var text = input
        text = text.replace(Regex("(https?://[^\\s?#\"']+)[?#][^\\s\"']*"), "$1")
        text = text.replace(Regex("(?i)\\b(Bearer|Basic|XBL3\\.0|MSAuth1\\.0)\\s+[^\\s\"',;]+"), "$1 [redatto]")
        text = text.replace(Regex("\\beyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]*"), "[token]")
        text = text.replace(Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}"), "[email]")
        text = text.replace(Regex("\\b\\d{12,}\\b"), "[id]")
        text = text.replace(Regex("\\b[A-Za-z0-9+_-]{40,}={0,2}"), "[dato]")
        return if (text.length > 1500) text.substring(0, 1500) + "…" else text
    }

    private fun addLog(line: String) {
        runOnUiThread {
            logLines.add("${timeFormat.format(Date())} $line")
            if (logLines.size > 500) logLines.removeAt(0)
            logView.text = logLines.joinToString("\n")
            logScroll.post { logScroll.fullScroll(View.FOCUS_DOWN) }
        }
    }

    private fun toggleLog() {
        logPanel.visibility = if (logPanel.visibility == View.VISIBLE) View.GONE else View.VISIBLE
    }

    private fun copyLog() {
        val clipboard = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("GTA6 Diagnostic", logLines.joinToString("\n")))
        Toast.makeText(this, "Log copiato", Toast.LENGTH_SHORT).show()
    }

    private fun goFullscreen() {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) goFullscreen()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            logPanel.visibility == View.VISIBLE -> logPanel.visibility = View.GONE
            webView.canGoBack() -> webView.goBack()
            else -> @Suppress("DEPRECATION") super.onBackPressed()
        }
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    private fun selectedUserAgent(): String {
        val prefs = getSharedPreferences("browser_profiles", MODE_PRIVATE)
        val original = android.webkit.WebSettings.getDefaultUserAgent(this)

        return when (prefs.getInt("ua_profile", 0)) {
            1 -> "Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/5.0 Chrome/94.0.4606.31 TV Safari/537.36"
            2 -> "$original Smart-TV"
            3 -> "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0"
            4 -> prefs.getString("custom_ua", original) ?: original
            else -> original
        }
    }

    private fun showUserAgentMenu() {
        val profiles = arrayOf(
            "Android originale",
            "Samsung Smart TV - Tizen 7.0",
            "Smart TV generica",
            "Windows Edge",
            "User-Agent personalizzato"
        )

        val prefs = getSharedPreferences("browser_profiles", MODE_PRIVATE)
        val current = prefs.getInt("ua_profile", 0)

        android.app.AlertDialog.Builder(this)
            .setTitle("User-Agent v0.12")
            .setSingleChoiceItems(profiles, current) { dialog, which ->
                if (which == 4) {
                    dialog.dismiss()
                    showCustomUserAgent()
                    return@setSingleChoiceItems
                }
                prefs.edit().putInt("ua_profile", which).apply()
                webView.settings.userAgentString = selectedUserAgent()
                addLog("Profilo UA: " + profiles[which])
                addLog("User-Agent: " + selectedUserAgent())
                dialog.dismiss()
                webView.loadUrl(SITE_NEW)
            }
            .setNegativeButton("Annulla", null)
            .show()
    }


    private fun showCustomUserAgent() {
        val prefs = getSharedPreferences("browser_profiles", MODE_PRIVATE)
        val input = android.widget.EditText(this)

        input.setText(
            prefs.getString(
                "custom_ua",
                webView.settings.userAgentString
            )
        )

        android.app.AlertDialog.Builder(this)
            .setTitle("User-Agent personalizzato")
            .setView(input)
            .setPositiveButton("Applica") { _, _ ->
                val ua = input.text.toString().trim()

                if (ua.isNotEmpty()) {
                    prefs.edit()
                        .putString("custom_ua", ua)
                        .putInt("ua_profile", 4)
                        .apply()

                    webView.settings.userAgentString = ua
                    addLog("Profilo UA: Personalizzato")
                    addLog("UA WebView: " + webView.settings.userAgentString)
                    webView.loadUrl(SITE_NEW)
                }
            }
            .setNegativeButton("Annulla", null)
            .show()
    }

}
