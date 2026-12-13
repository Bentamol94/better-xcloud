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
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var logView: TextView
    private lateinit var logScroll: ScrollView
    private val logLines = ArrayList<String>()
    private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.ITALY)
    private var userScript: String = ""
    private var documentStartSupported = false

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
        logScroll = ScrollView(this).apply {
            setBackgroundColor(Color.argb(215, 0, 0, 0))
            visibility = View.GONE
            addView(logView)
        }
        root.addView(logScroll, FrameLayout.LayoutParams(-1, -1))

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

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportMultipleWindows(false)
        }

        if (userScript.isEmpty()) {
            addLog("ERRORE: script Better xCloud non trovato nell'app")
        } else if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(webView, userScript, setOf("https://www.xbox.com"))
            documentStartSupported = true
            addLog("Script caricato all'avvio pagina (${userScript.length / 1024} KB)")
        } else {
            addLog("Avviso: WebView vecchia, lo script viene caricato in ritardo")
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                addLog("Pagina: $url")
                if (!documentStartSupported && userScript.isNotEmpty() &&
                    url.startsWith("https://www.xbox.com")
                ) {
                    view.evaluateJavascript(userScript, null)
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                val text = msg.message()
                val isDiag = text.contains("GTA6 Diagnostic")
                val isError = msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR
                if (isDiag || isError) {
                    val level = if (isError) "ERR" else msg.messageLevel().name.take(4)
                    addLog("$level $text (${msg.sourceId().substringAfterLast('/')}:${msg.lineNumber()})")
                }
                return super.onConsoleMessage(msg)
            }
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl("https://www.xbox.com/play")
        }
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
        logScroll.visibility = if (logScroll.visibility == View.VISIBLE) View.GONE else View.VISIBLE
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
            logScroll.visibility == View.VISIBLE -> logScroll.visibility = View.GONE
            webView.canGoBack() -> webView.goBack()
            else -> @Suppress("DEPRECATION") super.onBackPressed()
        }
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }
}
