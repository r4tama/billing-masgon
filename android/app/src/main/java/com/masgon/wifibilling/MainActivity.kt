package com.masgon.wifibilling

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.content.Context
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import com.getcapacitor.BridgeActivity
import com.getcapacitor.BridgeWebViewClient
import java.io.File

/**
 * Wifi Billing — MainActivity
 *
 * Jembatan native untuk menyimpan struk PNG langsung ke Galeri
 * (folder Pictures/WifiBilling) lewat MediaStore tanpa izin penyimpanan
 * pada Android 10+ (API 29+). Untuk Android 9 ke bawah (API 24-28)
 * memakai jalur MediaStore legacy + WRITE_EXTERNAL_STORAGE.
 *
 * Dipanggil dari JS: window.AndroidReceiptBridge.savePngToGallery(base64, fileName)
 */
class MainActivity : BridgeActivity() {

    class AndroidReceiptBridge(private val activity: Activity, private val webView: WebView) {

        @JavascriptInterface
        fun savePngToGallery(base64Data: String, fileName: String): Boolean {
            return try {
                val bytes = Base64.decode(base64Data, Base64.DEFAULT)
                val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                val resolver = activity.contentResolver

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    // Android 10+ : MediaStore scoped storage — tanpa permission
                    val values = ContentValues().apply {
                        put(MediaStore.Images.Media.DISPLAY_NAME, safeName)
                        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                        put(
                            MediaStore.Images.Media.RELATIVE_PATH,
                            Environment.DIRECTORY_PICTURES + "/WifiBilling"
                        )
                        put(MediaStore.Images.Media.IS_PENDING, 1)
                    }
                    val uri: Uri = resolver.insert(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values
                    ) ?: return false
                    resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return false
                    values.clear()
                    values.put(MediaStore.Images.Media.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                    true
                } else {
                    // Android 9 ke bawah: folder publik Pictures/WifiBilling + MediaStore legacy
                    val dir = File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
                        "WifiBilling"
                    )
                    if (!dir.exists()) dir.mkdirs()
                    val file = File(dir, safeName)
                    file.writeBytes(bytes)
                    val values = ContentValues().apply {
                        put(MediaStore.Images.Media.DISPLAY_NAME, safeName)
                        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                        put(MediaStore.Images.Media.DATA, file.absolutePath)
                    }
                    resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                    true
                }
            } catch (e: Exception) {
                e.printStackTrace()
                false
            }
        }

        /**
         * Buka dialog Print sistem Android untuk konten WebView saat ini.
         * Memakai CSS @media print yang sudah ada (scope ke #printArea) karena
         * WebView.createPrintDocumentAdapter merender lewat pipeline Chromium
         * yang sama dengan window.print() di browser biasa.
         */
        @JavascriptInterface
        fun printReceipt(): Boolean {
            val printManager = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager
                ?: return false
            activity.runOnUiThread {
                try {
                    val jobName = "Struk Pembayaran"
                    val printAdapter = webView.createPrintDocumentAdapter(jobName)
                    printManager.print(jobName, printAdapter, PrintAttributes.Builder().build())
                } catch (e: Exception) {
                    e.printStackTrace()
                }
            }
            return true
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            requestPermissions(
                arrayOf(android.Manifest.permission.WRITE_EXTERNAL_STORAGE),
                9001
            )
        }
        bridge.webView.addJavascriptInterface(AndroidReceiptBridge(this, bridge.webView), "AndroidReceiptBridge")

        // Cegat skema intent:// (dipakai buildWhatsAppTargets) agar WebView tidak mencoba
        // memuatnya sebagai halaman web: buka WhatsApp Business bila terpasang,
        // jika tidak fallback ke browser_fallback_url (wa.me).
        bridge.webView.webViewClient = object : BridgeWebViewClient(bridge) {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (url.startsWith("intent://")) {
                    try {
                        val intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                        if (intent.resolveActivity(packageManager) != null) {
                            startActivity(intent)
                        } else {
                            val fallbackUrl = intent.getStringExtra("browser_fallback_url")
                            if (fallbackUrl != null) {
                                try {
                                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl)))
                                } catch (e: Exception) {
                                    e.printStackTrace()
                                }
                            }
                        }
                    } catch (e: Exception) {
                        e.printStackTrace()
                    }
                    return true
                }
                return super.shouldOverrideUrlLoading(view, request)
            }
        }
    }
}
