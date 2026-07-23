package com.sethucare.tabbar

import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.Menu
import android.view.View
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.material.bottomnavigation.BottomNavigationView

/**
 * Native Android bottom navigation — the real Material 3 bar.
 *
 * The web layer (CSS) can only imitate Material; the genuine component with its active-pill
 * indicator, ripple and elevation is a native view. This plugin adds a [BottomNavigationView] as an
 * overlay on the activity's content frame, mirroring the iOS `NativeTabBarPlugin`: the same JS
 * bridge (`lib/nativeTabBar.ts`) drives both. Because the app theme is AppCompat (not Material), the
 * bar is built under a Material3 [ContextThemeWrapper] so it gets the M3 styling without changing
 * the whole app's theme.
 */
@CapacitorPlugin(name = "NativeTabBar")
class NativeTabBarPlugin : Plugin() {

    private var bottomNav: BottomNavigationView? = null
    private var tabIds: List<String> = emptyList()

    @PluginMethod
    fun configure(call: PluginCall) {
        val tabsArray = call.getArray("tabs")
        val activeId = call.getString("activeId")
        activity.runOnUiThread {
            val container = activity.findViewById<FrameLayout>(android.R.id.content) ?: run {
                call.reject("No host container")
                return@runOnUiThread
            }
            bottomNav?.let { container.removeView(it) }

            val themed = ContextThemeWrapper(
                activity,
                com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar,
            )
            val nav = BottomNavigationView(themed)
            val ids = mutableListOf<String>()

            val count = tabsArray?.length() ?: 0
            for (index in 0 until count) {
                val tab = tabsArray!!.getJSONObject(index)
                val id = tab.optString("id", index.toString())
                val title = tab.optString("title", "")
                val iconName = tab.optString("icon", "")
                val item = nav.menu.add(Menu.NONE, index, index, title)
                val iconRes =
                    activity.resources.getIdentifier(iconName, "drawable", activity.packageName)
                if (iconRes != 0) item.setIcon(iconRes)
                val badge = tab.optString("badge", "")
                if (badge.isNotEmpty()) applyBadge(nav, index, badge)
                ids.add(id)
            }
            tabIds = ids

            nav.setOnItemSelectedListener { menuItem ->
                val position = menuItem.itemId
                if (position in tabIds.indices) {
                    val payload = JSObject()
                    payload.put("id", tabIds[position])
                    notifyListeners("tabSelected", payload)
                }
                true
            }

            val params = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
            )
            params.gravity = Gravity.BOTTOM
            container.addView(nav, params)

            // Android 15 (targetSdk 35) is edge-to-edge: the content view runs under the system
            // gesture bar, so without this the labels are clipped by it. Pad the bar's bottom by
            // the navigation-bar inset so it always sits clear of the gesture area.
            ViewCompat.setOnApplyWindowInsetsListener(nav) { view, insets ->
                val navBar = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
                view.setPadding(0, 0, 0, navBar)
                insets
            }
            ViewCompat.requestApplyInsets(nav)

            activeId?.let { selectById(nav, it) }
            bottomNav = nav
            call.resolve()
        }
    }

    @PluginMethod
    fun setActiveTab(call: PluginCall) {
        val id = call.getString("id") ?: run { call.reject("id required"); return }
        activity.runOnUiThread {
            bottomNav?.let { selectById(it, id) }
            call.resolve()
        }
    }

    @PluginMethod
    fun setBadge(call: PluginCall) {
        val id = call.getString("id") ?: run { call.reject("id required"); return }
        val value = call.getString("value") ?: ""
        activity.runOnUiThread {
            val nav = bottomNav
            val position = tabIds.indexOf(id)
            if (nav != null && position >= 0) applyBadge(nav, position, value)
            call.resolve()
        }
    }

    @PluginMethod
    fun show(call: PluginCall) {
        activity.runOnUiThread {
            bottomNav?.visibility = View.VISIBLE
            call.resolve()
        }
    }

    @PluginMethod
    fun hide(call: PluginCall) {
        activity.runOnUiThread {
            bottomNav?.visibility = View.GONE
            call.resolve()
        }
    }

    private fun selectById(nav: BottomNavigationView, id: String) {
        val position = tabIds.indexOf(id)
        if (position >= 0) nav.selectedItemId = position
    }

    private fun applyBadge(nav: BottomNavigationView, position: Int, value: String) {
        if (value.isEmpty()) {
            nav.removeBadge(position)
            return
        }
        val badge = nav.getOrCreateBadge(position)
        badge.isVisible = true
        value.toIntOrNull()?.let { badge.number = it } // "9+" caps to the badge's own max display
    }
}
