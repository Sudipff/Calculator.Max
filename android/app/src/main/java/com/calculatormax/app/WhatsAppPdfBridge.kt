package com.calculatormax.app

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File

/**
 * Native Android WebView/TWA bridge for sharing generated PDF invoices directly to WhatsApp
 * using a secure FileProvider content:// URI and Intent.FLAG_GRANT_READ_URI_PERMISSION.
 *
 * Register in MainActivity:
 *   webView.addJavascriptInterface(WhatsAppPdfBridge(this), "Android")
 */
class WhatsAppPdfBridge(private val context: Context) {

    companion object {
        private const val DEFAULT_INVOICE_SUBDIR = "invoices"
        private const val WHATSAPP_PACKAGE = "com.whatsapp"
        private const val WHATSAPP_BUSINESS_PACKAGE = "com.whatsapp.w4b"
        private const val PDF_MIME_TYPE = "application/pdf"
        private const val STALE_CACHE_MS = 24L * 60L * 60L * 1000L
    }

    @JavascriptInterface
    fun getFileProviderAuthority(): String {
        return "${context.packageName}.fileprovider"
    }

    @JavascriptInterface
    fun createPdfContentUri(
        filename: String,
        pdfBase64: String,
        subdir: String? = DEFAULT_INVOICE_SUBDIR
    ): String? {
        return try {
            val pdfFile = writePdfToCache(filename, pdfBase64, subdir) ?: return null
            val contentUri = FileProvider.getUriForFile(
                context,
                getFileProviderAuthority(),
                pdfFile
            )
            contentUri.toString()
        } catch (_: Exception) {
            null
        }
    }

    @JavascriptInterface
    fun getPdfContentUri(
        filename: String,
        pdfBase64: String,
        subdir: String? = DEFAULT_INVOICE_SUBDIR
    ): String? = createPdfContentUri(filename, pdfBase64, subdir)

    @JavascriptInterface
    fun sendWhatsAppPdfIntent(payloadJson: String): Boolean {
        return try {
            val json = JSONObject(payloadJson)
            val filename = json.optString("filename", "Invoice.pdf")
            val subdir = json.optString("cacheSubdir", DEFAULT_INVOICE_SUBDIR)
            val pdfBase64 = json.optString("pdfBase64", "")
            val existingContentUri = json.optString("contentUri", "")
            val phone = json.optString("phone", "")
            val rawJid = json.optString("jid", "")
            val jid = when {
                rawJid.isNotBlank() -> rawJid
                phone.isNotBlank() -> "${phone.filter { it.isDigit() }}@s.whatsapp.net"
                else -> ""
            }
            val invoiceNumber = json.optString("invoiceNumber", "")

            val contentUri: Uri = if (existingContentUri.startsWith("content://")) {
                Uri.parse(existingContentUri)
            } else {
                val pdfFile = writePdfToCache(filename, pdfBase64, subdir) ?: return false
                FileProvider.getUriForFile(context, getFileProviderAuthority(), pdfFile)
            }

            launchDirectWhatsAppPdfIntent(
                contentUri = contentUri,
                filename = sanitizeFilename(filename),
                jid = jid,
                invoiceNumber = invoiceNumber
            )
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun shareWhatsAppPdf(payloadJson: String): Boolean = sendWhatsAppPdfIntent(payloadJson)

    @JavascriptInterface
    fun sharePdfToWhatsApp(
        phone: String,
        filename: String,
        pdfBase64: String,
        @Suppress("UNUSED_PARAMETER") pdfUrl: String
    ): Boolean {
        val cleanDigits = phone.filter { it.isDigit() }
        val jid = if (cleanDigits.isNotBlank()) "$cleanDigits@s.whatsapp.net" else ""
        val pdfFile = writePdfToCache(filename, pdfBase64, DEFAULT_INVOICE_SUBDIR) ?: return false
        val contentUri = FileProvider.getUriForFile(context, getFileProviderAuthority(), pdfFile)
        return launchDirectWhatsAppPdfIntent(
            contentUri = contentUri,
            filename = sanitizeFilename(filename),
            jid = jid,
            invoiceNumber = filename.removeSuffix(".pdf")
        )
    }

    private fun launchDirectWhatsAppPdfIntent(
        contentUri: Uri,
        filename: String,
        jid: String,
        invoiceNumber: String
    ): Boolean {
        val targetPackage = resolveInstalledWhatsAppPackage() ?: return false

        // Explicitly grant read permission on the FileProvider content:// URI to WhatsApp
        context.grantUriPermission(
            targetPackage,
            contentUri,
            Intent.FLAG_GRANT_READ_URI_PERMISSION
        )

        val intent = Intent(Intent.ACTION_SEND).apply {
            type = PDF_MIME_TYPE
            setPackage(targetPackage)
            putExtra(Intent.EXTRA_STREAM, contentUri)
            if (invoiceNumber.isNotBlank()) {
                putExtra(Intent.EXTRA_SUBJECT, "Invoice $invoiceNumber")
            }
            if (jid.isNotBlank()) {
                putExtra("jid", jid)
            }
            // Attach ClipData so Android 11+ propagates FLAG_GRANT_READ_URI_PERMISSION to EXTRA_STREAM
            clipData = ClipData.newRawUri(filename, contentUri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        return try {
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun resolveInstalledWhatsAppPackage(): String? {
        val candidates = listOf(WHATSAPP_PACKAGE, WHATSAPP_BUSINESS_PACKAGE)
        for (pkg in candidates) {
            if (isPackageInstalled(pkg)) {
                return pkg
            }
        }
        return null
    }

    private fun isPackageInstalled(packageName: String): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }

    private fun writePdfToCache(
        filename: String,
        pdfBase64: String,
        subdir: String?
    ): File? {
        if (pdfBase64.isBlank()) return null
        val safeSubdir = (subdir ?: DEFAULT_INVOICE_SUBDIR)
            .replace(Regex("[^a-zA-Z0-9_-]"), "")
            .ifBlank { DEFAULT_INVOICE_SUBDIR }
        val safeFilename = sanitizeFilename(filename)

        val targetDir = File(context.cacheDir, safeSubdir).apply {
            if (!exists()) mkdirs()
        }
        cleanupStaleInvoices(targetDir, safeFilename)

        val cleanBase64 = pdfBase64.substringAfter("base64,", pdfBase64).trim()
        val pdfBytes = Base64.decode(cleanBase64, Base64.DEFAULT)
        val outFile = File(targetDir, safeFilename)
        outFile.writeBytes(pdfBytes)
        return outFile
    }

    private fun sanitizeFilename(raw: String): String {
        val cleaned = raw.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "Invoice.pdf" }
        return if (cleaned.lowercase().endsWith(".pdf")) cleaned else "$cleaned.pdf"
    }

    private fun cleanupStaleInvoices(dir: File, keepFilename: String) {
        val cutoff = System.currentTimeMillis() - STALE_CACHE_MS
        dir.listFiles()?.forEach { file ->
            if (file.isFile && file.name != keepFilename && file.lastModified() < cutoff) {
                file.delete()
            }
        }
    }
}
